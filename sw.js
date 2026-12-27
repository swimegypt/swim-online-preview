/* This scope used to hold the LANESYNC preview; it lives in /lanesync/ now and
   the short link opens AQUANEX. This file exists only to retire the old service
   worker: it deletes the caches the preview left behind, unregisters itself and
   reloads the page, so a returning visitor sees the platform and not a cached
   copy of the old landing. It answers nothing from cache. */
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
      await self.registration.unregister();
      const clients = await self.clients.matchAll({ type: 'window' });
      for (const c of clients) { try { c.navigate(c.url); } catch (err) { /* the tab may be gone */ } }
    } catch (err) { /* nothing to clean */ }
  })());
});

self.addEventListener('fetch', () => { /* network only */ });
