/* SWIM EGYPT ONLINE — offline shell. App shell cached, plan cached after first read. */
const VERSION = 'swe-v2';
const SHELL = [
  'app.html', 'manifest.webmanifest', 'hero-film.jpg', 'icon-192.png', 'icon-512.png',
  'plan.json', 'plans/freestyle-foundation-12w.json', 'plans/freestyle-technique-12w.json', 'plans/race-prep-12w.json'
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // Navigations: serve the cached shell first so the app opens offline.
  if (req.mode === 'navigate' || url.pathname.endsWith('app.html') || url.pathname.endsWith('/')) {
    e.respondWith((async () => {
      const hit = await caches.match('app.html');
      return hit || fetch(req);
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
