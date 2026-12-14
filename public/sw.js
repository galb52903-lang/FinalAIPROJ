/* Circlo service worker (Nico). Human-reviewed only: agents may not edit this file (decision 0011).
 *
 * Cache name = "circlo-" + the build id passed in the script URL (/sw.js?b=<BUILD_ID>, set by app.js from
 * the generated config.js). A new deploy is a new script URL, so a new worker, a new cache, and the old
 * cache is deleted on activate.
 *
 *   /api/*, /.netlify/*, /auth/* (non-navigation)  not handled: straight to the network, never cached
 *   cross-origin (Supabase, photos, anything)      not handled, never cached
 *   non-GET, Range requests, /sw.js                not handled
 *   navigations                                    network first, then cached /index.html, then /offline.html
 *   navigations to /auth/*                         network only; offline shows /offline.html
 *   /config.js and /data/*                         network first, cached copy (this build only) when offline
 *   everything else same-origin (css, js, icons)   cache first, filled on first use
 */
'use strict';

const BUILD = (new URL(self.location.href).searchParams.get('b') || 'dev').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 64) || 'dev';
const PREFIX = 'circlo-';
const CACHE = PREFIX + BUILD;

// Must be cached or the install fails and is retried: the shell, offline page, manifest and icons.
const CORE = [
  '/index.html', '/offline.html', '/manifest.webmanifest',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon-180.png', '/icons/favicon.svg',
];
// Cached when present, skipped when not (a missing file must not block an update).
const OPTIONAL = [
  '/config.js',
  '/css/tokens.css', '/css/base.css', '/css/components.css', '/css/glass.css', '/css/shell.css',
  '/css/pages/marketplace.css', '/css/pages/auth.css', '/css/pages/review.css', '/css/pages/agents.css',
  '/vendor/supabase-js.mjs',
  '/js/app.js', '/js/router.js', '/js/routes.js', '/js/supabase.js', '/js/auth.js', '/js/api.js',
  '/js/lib/camera.js', '/js/lib/install.js', '/js/lib/photos.js', '/js/lib/identify.js', '/js/lib/insight.js',
  '/js/lib/geocode.js', '/js/lib/prescreen.js', '/js/lib/report.js',
  '/js/ui/components.js', '/js/ui/format.js',
  '/js/data/listings.js', '/js/data/needs.js', '/js/data/messages.js', '/js/data/business.js', '/js/data/review.js',
  '/js/pages/sign-in-sheet.js', '/js/pages/auth-confirm.js', '/js/pages/auth-callback.js', '/js/pages/auth-update-password.js',
  '/js/pages/business.js', '/js/pages/account.js', '/js/pages/browse.js', '/js/pages/listing.js', '/js/pages/sell.js', '/js/pages/my-listings.js',
  '/js/pages/needs.js', '/js/pages/need-matches.js', '/js/pages/messages.js', '/js/pages/conversation.js',
  '/js/pages/how-it-works.js', '/js/pages/resources.js', '/js/pages/policy.js', '/js/pages/not-found.js',
  '/js/pages/review.js', '/js/pages/agents.js',
];

const NEVER_PREFIXES = ['/api/', '/.netlify/', '/auth/'];

function startsWithAny(path, prefixes) { return prefixes.some((p) => path.startsWith(p)); }

// What to do with a request. Returns 'bypass' | 'navigation' | 'network-nav' | 'network-first' | 'static'.
function classify(request, origin) {
  if (request.method !== 'GET') return 'bypass';
  const url = new URL(request.url);
  if (url.origin !== origin) return 'bypass';
  if (request.headers && request.headers.get && request.headers.get('range')) return 'bypass';
  const path = url.pathname;
  if (path === '/sw.js') return 'bypass';
  if (request.mode === 'navigate') return startsWithAny(path, NEVER_PREFIXES) ? 'network-nav' : 'navigation';
  if (startsWithAny(path, NEVER_PREFIXES)) return 'bypass';
  if (path === '/config.js' || path.startsWith('/data/')) return 'network-first';
  return 'static';
}

function isHtml(response) { return (response.headers.get('content-type') || '').includes('text/html'); }

// Only keep good, same-origin answers. A missing asset on Netlify returns index.html with 200 (the SPA
// rewrite): never store that under a .js or .css name.
function cacheable(url, response) {
  if (!response || response.status !== 200 || response.type === 'opaque' || response.type === 'error') return false;
  const path = new URL(url, self.location.origin).pathname;
  if (isHtml(response) && !(path.endsWith('.html') || path === '/')) return false;
  return true;
}

// A redirected response cannot be served to a navigation. Rebuild it as a plain 200 response.
async function clean(response) {
  if (!response.redirected) return response;
  return new Response(await response.blob(), { status: response.status, statusText: response.statusText, headers: response.headers });
}

async function precache() {
  const cache = await caches.open(CACHE);
  await Promise.all(CORE.map(async (path) => {
    const res = await fetch(path, { cache: 'reload' });
    if (!cacheable(path, res)) throw new Error('precache failed: ' + path);
    await cache.put(path, await clean(res));
  }));
  await Promise.all(OPTIONAL.map(async (path) => {
    try {
      const res = await fetch(path, { cache: 'reload' });
      if (cacheable(path, res)) await cache.put(path, res);
    } catch { /* offline or missing: skip */ }
  }));
}

async function offlineFallback(request) {
  const cache = await caches.open(CACHE);
  const path = new URL(request.url).pathname;
  if (path.endsWith('.html')) {
    const exact = await cache.match(path);
    if (exact) return exact;
  }
  return (await cache.match('/index.html')) || (await cache.match('/offline.html')) ||
    new Response('You need a connection for this.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

async function handleNavigation(request) {
  try { return await fetch(request); } catch { return offlineFallback(request); }
}

async function handleNetworkNav(request) {
  try { return await fetch(request); } catch {
    const cache = await caches.open(CACHE);
    return (await cache.match('/offline.html')) ||
      new Response('You need a connection for this.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

async function handleNetworkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (cacheable(request.url, res)) await cache.put(request, res.clone());
    return res;
  } catch {
    return (await cache.match(request)) || Response.error();
  }
}

async function handleStatic(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const res = await fetch(request);
    if (cacheable(request.url, res)) await cache.put(request, res.clone());
    return res;
  } catch {
    return Response.error();
  }
}

const HANDLERS = {
  'navigation': handleNavigation,
  'network-nav': handleNetworkNav,
  'network-first': handleNetworkFirst,
  'static': handleStatic,
};

self.addEventListener('install', (event) => {
  // No skipWaiting here: the page offers a Reload button (message below) so an open page never
  // mixes old and new modules without the user choosing.
  event.waitUntil(precache());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const kind = classify(event.request, self.location.origin);
  if (kind === 'bypass') return;
  event.respondWith(HANDLERS[kind](event.request));
});
