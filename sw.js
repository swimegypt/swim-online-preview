/* SWIM EGYPT ONLINE — offline shell. Cache-first for the app, network-first for data. */
const VERSION = 'swe-v1';
const SHELL = ['app.html', 'manifest.webmanifest', 'mark.svg', 'hero-film.jpg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === location.origin;
  if (sameOrigin && (url.pathname.endsWith('app.html') || url.pathname.endsWith('/'))) {
    e.respondWith(caches.match('app.html').then((hit) => hit || fetch(req)));
    return;
  }
  if (sameOrigin) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
      return res;
    }).catch(() => hit)));
  }
});
