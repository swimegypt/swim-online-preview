// SWIM EGYPT ONLINE — watch sync edge function (COROS first, Polar later)
//
// Routes (all under /functions/v1/watch):
//   POST /start      { provider:'coros', region:'us'|'eu'|'cn' }  -> { url }
//   GET  /callback   ?code=&state=                                -> 302 back to the app
//   POST /sync                                                    -> { added, total }
//   POST /disconnect                                              -> { ok }
//
// Free stack: no vendor fee, no company account. COROS is reached through its
// self-service MCP OAuth server (dynamic client registration, PKCE), and each
// swimmer authorizes their own account.
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP_URL = Deno.env.get("WATCH_APP_URL") ?? "https://swimegypt.github.io/swim-online-preview/app.html";
const ALLOWED_ORIGIN = Deno.env.get("WATCH_ALLOWED_ORIGIN") ?? "https://swimegypt.github.io";

const REGIONS: Record<string, string> = {
  us: "https://mcpus.coros.com", // United States and other regions (default)
  eu: "https://mcpeu.coros.com",
  cn: "https://mcpcn.coros.com",
};
const SCOPE = "openid mcp.tools offline_access";
const MCP_PROTOCOL = "2025-06-18";

const cors = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Vary": "Origin",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const randomToken = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(digest));
}

/* ---------------- MCP (JSON-RPC over streamable HTTP) ---------------- */

type McpReply = { json: any; sessionId: string | null };

function readRpc(payload: string): any | null {
  const body = payload.trim();
  if (body.startsWith("{")) {
    try { return JSON.parse(body); } catch { /* fall through to SSE */ }
  }
  const events: any[] = [];
  for (const line of body.split(/\r?\n/)) {
    const m = line.match(/^data:\s*(.+)$/);
    if (!m) continue;
    try { events.push(JSON.parse(m[1])); } catch { /* ignore keep-alives */ }
  }
  return events.find((e) => e && (e.result !== undefined || e.error !== undefined)) ?? events.at(-1) ?? null;
}

async function mcpPost(base: string, token: string, message: unknown, sessionId?: string | null): Promise<McpReply> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Accept": "application/json, text/event-stream",
    "Authorization": `Bearer ${token}`,
    "MCP-Protocol-Version": MCP_PROTOCOL,
  };
  if (sessionId) headers["Mcp-Session-Id"] = sessionId;
  const res = await fetch(`${base}/mcp`, { method: "POST", headers, body: JSON.stringify(message) });
  const nextSession = res.headers.get("mcp-session-id") ?? sessionId ?? null;
  const text = await res.text();
  if (!res.ok && !text) throw new Error(`mcp ${res.status}`);
  return { json: readRpc(text), sessionId: nextSession };
}

async function mcpCallTool(base: string, token: string, name: string, args: Record<string, unknown>) {
  const init = await mcpPost(base, token, {
    jsonrpc: "2.0", id: 1, method: "initialize",
    params: { protocolVersion: MCP_PROTOCOL, capabilities: {}, clientInfo: { name: "swim-egypt-online", version: "1.0.0" } },
  });
  if (init.json?.error) throw new Error(`mcp init: ${init.json.error.message ?? "failed"}`);
  const session = init.sessionId;
  // notification, no id, no reply expected
  await mcpPost(base, token, { jsonrpc: "2.0", method: "notifications/initialized" }, session);
  const out = await mcpPost(base, token, {
    jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args },
  }, session);
  if (out.json?.error) throw new Error(`mcp tool: ${out.json.error.message ?? "failed"}`);
  const content = out.json?.result?.content ?? [];
  const text = content.filter((c: any) => c?.type === "text").map((c: any) => c.text).join("\n");
  return { text, raw: out.json };
}

/* ---------------- parsing COROS activity records ----------------
   querySportRecords answers with a readable report, for example:

     Sport Records — 2026-09-19 to 2026-10-18 (1 records)

     1. Sport(9807) — 2026-10-03
        Duration: 2:12:38 | Distance: 12.03 km
        Average Pace: 11:01 /km

   The parser below reads that shape and keeps the raw text on every row, so a
   change on COROS's side shows up as a row we can re-parse instead of lost data.
----------------------------------------------------------------- */
export type WatchActivity = {
  provider_activity_id: string;
  sport_code: number | null;
  started_on: string;
  distance_m: number | null;
  duration_s: number | null;
  avg_hr: number | null;
  raw: string;
};

export function parseSportRecords(text: string): WatchActivity[] {
  const rows: WatchActivity[] = [];
  let cur: Partial<WatchActivity> | null = null;
  const flush = () => {
    if (!cur || !cur.started_on) { cur = null; return; }
    rows.push({
      provider_activity_id: `${cur.sport_code ?? 0}:${cur.started_on}:${cur.duration_s ?? 0}:${cur.distance_m ?? 0}`,
      sport_code: cur.sport_code ?? null,
      started_on: cur.started_on,
      distance_m: cur.distance_m ?? null,
      duration_s: cur.duration_s ?? null,
      avg_hr: cur.avg_hr ?? null,
      raw: cur.raw ?? "",
    });
    cur = null;
  };
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    const head = line.match(/^\d+\.\s*Sport\((\d+)\)\s*[—–-]+\s*(\d{4}-\d{2}-\d{2})/);
    if (head) {
      flush();
      cur = { sport_code: Number(head[1]), started_on: head[2], raw: line };
      continue;
    }
    if (!cur) continue;
    cur.raw = `${cur.raw}\n${line}`;
    const dur = line.match(/Duration:?\s*(\d+):(\d{2})(?::(\d{2}))?/i);
    if (dur && cur.duration_s == null) {
      cur.duration_s = dur[3]
        ? Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3])
        : Number(dur[1]) * 60 + Number(dur[2]);
    }
    const dist = line.match(/Distance:?\s*([\d.,]+)\s*km/i);
    if (dist && cur.distance_m == null) {
      cur.distance_m = Math.round(Number(dist[1].replace(/,/g, "")) * 1000);
    }
    const hr = line.match(/Heart\s*Rate:?\s*(\d{2,3})/i);
    if (hr && cur.avg_hr == null) cur.avg_hr = Number(hr[1]);
  }
  flush();
  return rows;
}

/* ---------------- helpers ---------------- */

function weekNoFor(startedOn: string | null | undefined, date: string): number | null {
  if (!startedOn) return null;
  const a = Date.parse(`${startedOn}T00:00:00Z`);
  const b = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  const w = Math.floor((b - a) / 604800000) + 1;
  return w >= 1 && w <= 52 ? w : null;
}
const yyyymmdd = (d: Date) =>
  `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;

async function userFromRequest(req: Request, db: SupabaseClient) {
  const header = req.headers.get("Authorization") ?? "";
  const token = header.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user;
}

async function clientIdFor(db: SupabaseClient, base: string, region: string): Promise<string> {
  const fixed = Deno.env.get(`COROS_CLIENT_ID_${region.toUpperCase()}`);
  if (fixed) return fixed;
  const { data } = await db.from("watch_oauth_clients").select("client_id").eq("region", region).maybeSingle();
  if (data?.client_id) return data.client_id;
  const res = await fetch(`${base}/connect/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "SWIM EGYPT ONLINE",
      redirect_uris: [`${SUPABASE_URL}/functions/v1/watch/callback`],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: SCOPE,
    }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.client_id) throw new Error(`registration failed (${res.status})`);
  await db.from("watch_oauth_clients").upsert({ region, client_id: body.client_id }, { onConflict: "region" });
  return body.client_id as string;
}

async function accessTokenFor(db: SupabaseClient, conn: any): Promise<string> {
  const exp = conn.token_expires_at ? Date.parse(conn.token_expires_at) : 0;
  if (conn.access_token && exp - Date.now() > 120_000) return conn.access_token;
  if (!conn.refresh_token) throw new Error("session expired, reconnect the watch");
  const base = REGIONS[conn.region] ?? REGIONS.us;
  const res = await fetch(`${base}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: conn.refresh_token,
      client_id: conn.client_id,
    }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.access_token) throw new Error("refresh failed, reconnect the watch");
  await db.from("watch_connections").update({
    access_token: body.access_token,
    refresh_token: body.refresh_token ?? conn.refresh_token,
    token_expires_at: body.expires_in ? new Date(Date.now() + body.expires_in * 1000).toISOString() : null,
    last_error: null,
  }).eq("id", conn.id);
  return body.access_token as string;
}

async function syncConnection(db: SupabaseClient, conn: any, days = 30) {
  const base = REGIONS[conn.region] ?? REGIONS.us;
  const token = await accessTokenFor(db, conn);
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const { text } = await mcpCallTool(base, token, "querySportRecords", {
    startDate: yyyymmdd(start),
    endDate: yyyymmdd(end),
    limit: 100,
  });
  const rows = parseSportRecords(text);
  const { data: profile } = await db.from("profiles").select("started_on").eq("id", conn.user_id).maybeSingle();
  const payload = rows.map((r) => ({
    user_id: conn.user_id,
    provider: conn.provider,
    provider_activity_id: r.provider_activity_id,
    sport_code: r.sport_code,
    started_on: r.started_on,
    distance_m: r.distance_m,
    duration_s: r.duration_s,
    avg_hr: r.avg_hr,
    week_no: weekNoFor(profile?.started_on, r.started_on),
    raw: r.raw,
  }));
  let added = 0;
  if (payload.length) {
    const { data, error } = await db.from("watch_activities")
      .upsert(payload, { onConflict: "user_id,provider,provider_activity_id", ignoreDuplicates: true })
      .select("id");
    if (error) throw new Error(`save failed: ${error.message}`);
    added = data?.length ?? 0;
  }
  await db.from("watch_connections").update({ last_sync_at: new Date().toISOString(), last_error: null }).eq("id", conn.id);
  return { added, found: payload.length };
}

/* ---------------- handler ---------------- */

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  const route = url.pathname.split("/").pop();
  const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  try {
    if (route === "start" && req.method === "POST") {
      const user = await userFromRequest(req, db);
      if (!user) return json({ error: "sign in first" }, 401);
      const body = await req.json().catch(() => ({}));
      const provider = body.provider === "polar" ? "polar" : "coros";
      if (provider === "polar") return json({ error: "Polar is not switched on yet" }, 400);
      const region = REGIONS[body.region] ? body.region : "us";
      const base = REGIONS[region];
      const clientId = await clientIdFor(db, base, region);
      const state = randomToken(24);
      const verifier = randomToken(32);
      const redirectUri = `${SUPABASE_URL}/functions/v1/watch/callback`;
      const { error } = await db.from("watch_oauth_states").insert({
        state, user_id: user.id, provider, region, client_id: clientId,
        code_verifier: verifier, redirect_uri: redirectUri,
      });
      if (error) return json({ error: "could not start" }, 500);
      const authorize = new URL(`${base}/oauth2/authorize`);
      authorize.searchParams.set("response_type", "code");
      authorize.searchParams.set("client_id", clientId);
      authorize.searchParams.set("redirect_uri", redirectUri);
      authorize.searchParams.set("scope", SCOPE);
      authorize.searchParams.set("state", state);
      authorize.searchParams.set("code_challenge", await pkceChallenge(verifier));
      authorize.searchParams.set("code_challenge_method", "S256");
      return json({ url: authorize.toString() });
    }

    if (route === "callback" && req.method === "GET") {
      const state = url.searchParams.get("state") ?? "";
      const code = url.searchParams.get("code") ?? "";
      const fail = (why: string) => Response.redirect(`${APP_URL}?watch=error&why=${encodeURIComponent(why)}`, 302);
      if (!state || !code) return fail("cancelled");
      const { data: row } = await db.from("watch_oauth_states").select("*").eq("state", state).maybeSingle();
      if (!row || row.used_at) return fail("state");
      if (Date.now() - Date.parse(row.created_at) > 600_000) return fail("expired");
      await db.from("watch_oauth_states").update({ used_at: new Date().toISOString() }).eq("state", state);
      const base = REGIONS[row.region] ?? REGIONS.us;
      const res = await fetch(`${base}/oauth2/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: row.redirect_uri,
          client_id: row.client_id,
          code_verifier: row.code_verifier,
        }),
      });
      const tok = await res.json().catch(() => null);
      if (!res.ok || !tok?.access_token) return fail("token");
      const { data: conn, error } = await db.from("watch_connections").upsert({
        user_id: row.user_id,
        provider: row.provider,
        region: row.region,
        client_id: row.client_id,
        access_token: tok.access_token,
        refresh_token: tok.refresh_token ?? null,
        token_expires_at: tok.expires_in ? new Date(Date.now() + tok.expires_in * 1000).toISOString() : null,
        scope: tok.scope ?? SCOPE,
        status: "connected",
        last_error: null,
      }, { onConflict: "user_id,provider" }).select().maybeSingle();
      if (error || !conn) return fail("save");
      try { await syncConnection(db, conn, 90); } catch (e) {
        await db.from("watch_connections").update({ last_error: String((e as Error).message).slice(0, 300) }).eq("id", conn.id);
      }
      return Response.redirect(`${APP_URL}?watch=connected`, 302);
    }

    if (route === "sync" && req.method === "POST") {
      const user = await userFromRequest(req, db);
      if (!user) return json({ error: "sign in first" }, 401);
      const { data: conn } = await db.from("watch_connections")
        .select("*").eq("user_id", user.id).eq("status", "connected").maybeSingle();
      if (!conn) return json({ error: "no watch connected" }, 404);
      try {
        const out = await syncConnection(db, conn, 30);
        return json(out);
      } catch (e) {
        await db.from("watch_connections").update({ last_error: String((e as Error).message).slice(0, 300) }).eq("id", conn.id);
        return json({ error: String((e as Error).message) }, 502);
      }
    }

    if (route === "disconnect" && req.method === "POST") {
      const user = await userFromRequest(req, db);
      if (!user) return json({ error: "sign in first" }, 401);
      const { data: conn } = await db.from("watch_connections")
        .select("*").eq("user_id", user.id).maybeSingle();
      if (!conn) return json({ ok: true });
      const base = REGIONS[conn.region] ?? REGIONS.us;
      try {
        await fetch(`${base}/oauth2/revoke`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token: conn.access_token, client_id: conn.client_id }),
        });
      } catch { /* revoking is best effort; local delete still happens */ }
      await db.from("watch_connections").delete().eq("id", conn.id);
      return json({ ok: true });
    }

    return json({ error: "not found" }, 404);
  } catch (e) {
    return json({ error: String((e as Error).message).slice(0, 300) }, 500);
  }
});
