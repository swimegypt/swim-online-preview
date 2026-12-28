// AQUANEX — the service worker that makes the parent app installable and lets a
// notification arrive while the app is closed.
//
// Two jobs: keep the shell on the phone so the app opens without a network, and
// receive a push and open the right screen when the parent taps it. Nothing here
// holds club data: the pages fetch their own, and an offline open says so.

const CACHE = 'aquanex-shell-v1';
const SHELL = [
  './app.html',
  './manifest.json',
  './css/aquanex.css',
  './css/fonts.css',
  './js/app.js',
  './js/api.js',
  './js/i18n.js',
  './js/parent-app.js',
  './assets/icon-192.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // one missing file must not cost the whole install
    await Promise.all(SHELL.map((url) => cache.add(url).catch(() => null)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const isShellFile = (url) => /\.(?:js|css|json|html)$/.test(url.pathname);

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;       // the database is never cached
  if (!url.pathname.includes('/aquanex/')) return;

  // a page: always try the network first, so a deploy is seen on the next open
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(CACHE);
        cache.put(req, fresh.clone()).catch(() => null);
        return fresh;
      } catch (e) {
        const cache = await caches.open(CACHE);
        return (await cache.match(req)) || (await cache.match('./app.html')) ||
          new Response('<h1>AQUANEX</h1><p>لا يوجد اتصال.</p>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
    })());
    return;
  }

  // code and styles: fresh when online, the stored copy when not
  if (isShellFile(url)) {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(CACHE);
        cache.put(req, fresh.clone()).catch(() => null);
        return fresh;
      } catch (e) {
        return (await caches.match(req)) || Response.error();
      }
    })());
    return;
  }

  // pictures and fonts: the stored copy first
  event.respondWith((async () => {
    const hit = await caches.match(req);
    if (hit) return hit;
    try {
      const fresh = await fetch(req);
      const cache = await caches.open(CACHE);
      cache.put(req, fresh.clone()).catch(() => null);
      return fresh;
    } catch (e) {
      return Response.error();
    }
  })());
});

// where a notification goes when the parent taps it
function routeOf(data) {
  const route = data && typeof data.route === 'string' ? data.route : '';
  return /^#\/[a-z]+/.test(route) ? route : '#/notif';
}

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { title: 'AQUANEX', body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'AQUANEX';
  const options = {
    body: data.body || '',
    icon: './assets/icon-192.png',
    badge: './assets/icon-192.png',
    dir: data.dir === 'ltr' ? 'ltr' : 'rtl',
    lang: data.lang === 'en' ? 'en' : 'ar',
    // the same notification twice is one notification on the phone
    tag: data.tag || data.id || 'aquanex',
    renotify: false,
    data: { route: routeOf(data), id: data.id || null },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const route = routeOf(event.notification.data);
  const target = new URL('./app.html' + route, self.registration.scope).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of all) {
      if (!client.url.includes('/aquanex/')) continue;
      // an open app: move it to the screen the notification is about
      client.postMessage({ type: 'aquanex-route', route });
      if ('focus' in client) return client.focus();
    }
    if (self.clients.openWindow) return self.clients.openWindow(target);
    return null;
  })());
});

// the browser rotated the subscription: register the new endpoint if a page is
// open. With no page open the app re-registers on its next open, because it
// checks whether the endpoint the database has is still the live one.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    all.forEach((c) => c.postMessage({ type: 'aquanex-resubscribe' }));
  })());
});
