/* SWIM EGYPT ONLINE — offline shell. App shell cached, plan cached after first read. */
const VERSION = 'swe-v21';
const SHELL = [
  'app.html', 'manifest.webmanifest', 'hero-film.jpg', 'hero-bg-sm.webp', 'hero-mobile-sm.webp', 'icon-192.png', 'icon-512.png',
  'plan.json', 'courses.html', 'plans/courses/level1.json', 'plans/courses/lessons.json', 'plans/courses/steps-short.json', 'review-poster.webp', 'plans/freestyle-foundation-12w.json', 'plans/freestyle-technique-12w.json', 'plans/race-prep-12w.json', 'plans/seasons/teams.json'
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

  // The app shell opens offline. Other pages (marketing, ar.html) always go to the network
  // first so a stale shell can never replace a different page in the same scope.
  const isAppShell = url.pathname.endsWith('app.html') || url.pathname.endsWith('/');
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
