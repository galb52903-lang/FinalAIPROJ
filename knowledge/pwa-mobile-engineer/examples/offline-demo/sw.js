// Worked example: Circlo service worker (MDN "Using Service Workers": install -> activate -> fetch).
// Bump VERSION on every deploy so an Approve-triggered redeploy replaces old caches.
const VERSION = 'circlo-v1';
const SHELL = ['/', '/index.html', '/offline.html', '/manifest.webmanifest', '/icons/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== VERSION) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;

  // Never cache actions that need the network: AI, messages, agents, auth.
  if (/^\/api\/(identify|messages|agent|auth)/.test(url.pathname)) return;

  // Browse data: network-first, fall back to the last saved copy.
  if (url.pathname.startsWith('/api/listings')) {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      try {
        const fresh = await fetch(event.request);
        cache.put(event.request, fresh.clone());
        return fresh;
      } catch {
        return (await cache.match(event.request)) ?? new Response('[]', { headers: { 'content-type': 'application/json' } });
      }
    })());
    return;
  }

  // App shell: cache-first; unknown pages offline -> offline.html.
  event.respondWith((async () => {
    const hit = await caches.match(event.request);
    if (hit) return hit;
    try { return await fetch(event.request); } catch {
      if (event.request.mode === 'navigate') return caches.match('/offline.html');
      return Response.error();
    }
  })());
});
