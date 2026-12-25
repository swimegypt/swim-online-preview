/* SWIM EGYPT ONLINE — offline shell. App shell cached, plan cached after first read. */
const VERSION = 'swe-v22';
const SHELL = [
  'app.html', 'manifest.webmanifest', 'hero-film.jpg', 'hero-bg-sm.webp', 'hero-mobile-sm.webp', 'icon-192.png', 'icon-512.png',
  'plan.json', 'courses.html', 'plans/courses/level1.json', 'plans/courses/lessons.json', 'plans/courses/steps-short.json', 'review-poster.webp', 'plans/freestyle-foundation-12w.json', 'plans/freestyle-technique-12w.json', 'plans/race-prep-12w.json', 'plans/seasons/teams.json'
];

// (٢٥ ديسمبر ٢٠٢٦) مسار AQUANEX جوه نفس النطاق: الـSW مايتدخلش فيه خالص.
// السبب: الشرط القديم كان بيعتبر أي مسار بينتهي بـ«/» هو شل التطبيق، فكان بيقدّم
// app.html القديم لـ/aquanex/ بدل الصفحة الحقيقية.
const SCOPE_PATH = new URL(self.registration.scope).pathname;
const AQUANEX_PATH = SCOPE_PATH + 'aquanex/';

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
    // مرة واحدة مع كل نسخة: الصفحات اللي كانت مفتوحة على الشل القديم تاخد الملف الصح فورًا.
    try {
      const cs = await self.clients.matchAll({ type: 'window' });
      for (const c of cs) { try { await c.navigate(c.url); } catch (err) {} }
    } catch (err) {}
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // The app shell opens offline. Other pages (marketing, ar.html) always go to the network
  // first so a stale shell can never replace a different page in the same scope.
  if (url.pathname.indexOf(AQUANEX_PATH) === 0) return; // AQUANEX: مفيش أي تدخل
  const isAppShell = url.pathname === SCOPE_PATH || url.pathname === SCOPE_PATH + 'index.html' || url.pathname.endsWith('app.html');
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      if (isAppShell) {
        const hit = await caches.match('app.html');
        if (hit) return hit;
      }
      try {
        const res = await fetch(req);
        if (isAppShell && res && res.ok) caches.open(VERSION).then((c) => c.put('app.html', res.clone())).catch(() => {});
        return res;
      } catch (err) {
        const hit = await caches.match(req);
        return hit || (await caches.match('app.html')) || new Response('', { status: 504, statusText: 'offline' });
      }
    })());
    return;
  }

  // Everything else same-origin: cache-first, refresh in the background.
  e.respondWith((async () => {
    const hit = await caches.match(req);
    if (hit) {
      fetch(req).then((res) => { if (res && res.ok) caches.open(VERSION).then((c) => c.put(req, res.clone())).catch(() => {}); }).catch(() => {});
      return hit;
    }
    try {
      const res = await fetch(req);
      if (res && res.ok) caches.open(VERSION).then((c) => c.put(req, res.clone())).catch(() => {});
      return res;
    } catch (err) {
      return new Response('', { status: 504, statusText: 'offline' });
    }
  })());
});
