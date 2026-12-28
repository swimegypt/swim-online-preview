// AQUANEX — the sender. One POST from the database's cron drains the notification
// outbox and hands each row to the phones that belong to its parent.
//
// No dependencies: the REST call, the Web Push encryption (RFC 8291) and the VAPID
// signature are done with fetch and Web Crypto, so this runs on the free plan.
//
// A phone that answers 404 or 410 is gone for good: its subscription row is deleted.
// A phone that answers anything else keeps its row, and the notification stays
// unsent so the next run tries again.

const enc = new TextEncoder();

const b64uToBytes = (s) => {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
};
const bytesToB64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function hkdf(ikm, salt, info, len) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8);
  return new Uint8Array(bits);
}

// the browser's public key is an uncompressed P-256 point: 0x04 || x || y
async function ecdhPublicKey(raw) {
  return crypto.subtle.importKey('raw', raw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
}

async function encryptPayload(payloadObj, p256dh, authSecret) {
  const uaPublic = b64uToBytes(p256dh);
  const auth = b64uToBytes(authSecret);
  const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await ecdhPublicKey(uaPublic);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));

  const info = new Uint8Array([...enc.encode('WebPush: info\u0000'), ...uaPublic, ...asPublic]);
  const ikm = await hkdf(shared, auth, info, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(ikm, salt, enc.encode('Content-Encoding: aes128gcm\u0000'), 16);
  const nonce = await hkdf(ikm, salt, enc.encode('Content-Encoding: nonce\u0000'), 12);

  const plain = new Uint8Array([...enc.encode(JSON.stringify(payloadObj)), 2]); // 2 = last record
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, plain));

  const header = new Uint8Array(16 + 4 + 1 + 65);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096, false);
  header[20] = 65;
  header.set(asPublic, 21);
  const body = new Uint8Array(header.length + cipher.length);
  body.set(header, 0);
  body.set(cipher, header.length);
  return body;
}

let vapidCache = null;
async function vapidKey() {
  if (vapidCache) return vapidCache;
  const jwk = JSON.parse(Deno.env.get('VAPID_PRIVATE_JWK') || '{}');
  const key = await crypto.subtle.importKey('jwk', { ...jwk, key_ops: ['sign'], ext: true },
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  vapidCache = { key, publicKey: Deno.env.get('VAPID_PUBLIC') || '' };
  return vapidCache;
}

async function vapidHeaders(endpoint) {
  const { key, publicKey } = await vapidKey();
  const audience = new URL(endpoint).origin;
  const header = { typ: 'JWT', alg: 'ES256' };
  const claims = {
    aud: audience,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@aquanex.app',
  };
  const body = `${bytesToB64u(enc.encode(JSON.stringify(header)))}.${bytesToB64u(enc.encode(JSON.stringify(claims)))}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(body)));
  const jwt = `${body}.${bytesToB64u(sig)}`;
  return { Authorization: `vapid t=${jwt}, k=${publicKey}`, TTL: '86400' };
}

function localized(n, locale) {
  const en = locale === 'en';
  // the club's name is the title of every push, the way the live system sends it; the news
  // itself (who, which session, what it cost) is the line underneath
  const line = (en && n.title_en) || n.title || '';
  const detail = (en && n.body_en) || n.body || '';
  return {
    title: n.org_name || 'Swim Egypt Academy',
    body: [line, detail].filter(Boolean).join(' — '),
    lang: en ? 'en' : 'ar',
    dir: en ? 'ltr' : 'rtl',
    route: n.route || '#/notif',
    id: n.id,
    tag: n.id,
  };
}

async function sendOne(n, sub) {
  const payload = localized(n, sub.locale);
  const body = await encryptPayload(payload, sub.p256dh, sub.auth);
  const headers = await vapidHeaders(sub.endpoint);
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { ...headers, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' },
    body,
  });
  return res.status;
}

Deno.serve(async (req) => {
  const url = Deno.env.get('SUPABASE_URL');
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const given = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  // the sender's own key, kept in the vault and handed to this function as a secret.
  // The service role key is the fallback, so a fresh project works without extra setup.
  const key = Deno.env.get('PUSH_SEND_KEY') || service;
  if (!key || given !== key) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
  }

  const rpc = async (fn, args) => {
    const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args || {}),
    });
    if (!res.ok) throw new Error(`${fn}: ${res.status} ${await res.text()}`);
    return res.json().catch(() => null);
  };

  let rows = [];
  try { rows = await rpc('notification_outbox', { p_limit: 50 }); }
  catch (e) { return new Response(JSON.stringify({ error: String(e) }), { status: 500 }); }

  const report = { picked: rows.length, sent: 0, dropped: 0, failed: 0 };
  for (const n of rows) {
    const subs = Array.isArray(n.subs) ? n.subs : [];
    if (!subs.length) { await rpc('mark_notification_sent', { p_id: n.id, p_ok: true }).catch(() => null); continue; }
    let ok = false;
    for (const sub of subs) {
      try {
        const status = await sendOne(n, sub);
        if (status === 201 || status === 200 || status === 202) { ok = true; report.sent += 1; }
        else if (status === 404 || status === 410) {
          report.dropped += 1;
          await fetch(`${url}/rest/v1/push_subscriptions?endpoint=eq.${encodeURIComponent(sub.endpoint)}`, {
            method: 'DELETE',
            headers: { apikey: service, Authorization: `Bearer ${service}` },
          }).catch(() => null);
        } else { report.failed += 1; }
      } catch (e) { report.failed += 1; }
    }
    if (ok) await rpc('mark_notification_sent', { p_id: n.id, p_ok: true }).catch(() => null);
  }
  return new Response(JSON.stringify(report), { headers: { 'Content-Type': 'application/json' } });
});
