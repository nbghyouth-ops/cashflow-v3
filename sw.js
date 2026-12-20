// src/sw.js
// Service Worker STRICT ONLINE-ONLY pass-through (PRD N-08, Bab 6).
// Tidak memakai Cache Storage, precache, offline fallback, background sync, atau push.

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  event.respondWith(fetch(event.request));
});
