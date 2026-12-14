// Runs public/sw.js in a node vm with a fake cache and network, and checks the rules in
// docs/architecture-plan.md section 7: what is cached, what never is, and the offline fallbacks.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const SRC = await readFile(fileURLToPath(new URL('../../public/sw.js', import.meta.url)), 'utf8');
const ORIGIN = 'https://circlo.test';

function makeWorld({ build = 'b1', files = {}, online = true, existing = {} } = {}) {
  const stores = new Map(Object.entries(existing).map(([name, keys]) => [name, new Map(keys.map((k) => [k, new Response('old')]))]));
  const key = (r) => { const u = new URL(typeof r === 'string' ? r : r.url, ORIGIN); return u.pathname + u.search; };
  const mkCache = (m) => ({
    async match(r) { const hit = m.get(key(r)); return hit ? hit.clone() : undefined; },
    async put(r, res) { m.set(key(r), res); },
  });
  const caches = {
    async open(name) { if (!stores.has(name)) stores.set(name, new Map()); return mkCache(stores.get(name)); },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
  };
  const state = { online, fetched: [], claimed: false, skipped: false };
  const listeners = {};
  const self = {
    location: new URL(`${ORIGIN}/sw.js?b=${build}`),
    addEventListener: (t, fn) => { listeners[t] = fn; },
    clients: { claim: async () => { state.claimed = true; } },
    skipWaiting: () => { state.skipped = true; },
  };
  const doFetch = async (input) => {
    const url = new URL(typeof input === 'string' ? input : input.url, ORIGIN);
    state.fetched.push(url.pathname);
    if (!state.online) throw new TypeError('network down');
    const f = files[url.pathname];
    if (f === undefined) return new Response('<html>spa fallback</html>', { status: 200, headers: { 'content-type': 'text/html' } });
    return new Response(f.body, { status: 200, headers: { 'content-type': f.type } });
  };
  const ctx = vm.createContext({ self, caches, fetch: doFetch, Response, URL, Headers, console });
  vm.runInContext(SRC, ctx);
  const run = async (type, extra = {}) => {
    let p; const event = { waitUntil: (x) => { p = x; }, ...extra };
    listeners[type](event); await p;
  };
  const request = (path, { method = 'GET', mode = 'cors', origin = ORIGIN, headers = {} } = {}) =>
    ({ url: origin + path, method, mode, headers: new Headers(headers) });
  const fetchEvent = async (req) => {
    let p; let handled = false;
    listeners.fetch({ request: req, respondWith: (x) => { handled = true; p = x; } });
    return handled ? await p : null;
  };
  return { state, stores, run, request, fetchEvent, listeners, setOnline: (v) => { state.online = v; } };
}

const SITE = {
  '/index.html': { body: '<html>shell</html>', type: 'text/html' },
  '/offline.html': { body: '<html>offline</html>', type: 'text/html' },
  '/manifest.webmanifest': { body: '{}', type: 'application/manifest+json' },
  '/icons/icon-192.png': { body: 'p', type: 'image/png' }, '/icons/icon-512.png': { body: 'p', type: 'image/png' },
  '/icons/apple-touch-icon-180.png': { body: 'p', type: 'image/png' }, '/icons/favicon.svg': { body: '<svg/>', type: 'image/svg+xml' },
  '/config.js': { body: 'export const BUILD_ID="b1"', type: 'text/javascript' },
  '/js/app.js': { body: 'console.log(1)', type: 'text/javascript' },
  '/data/warm-v16.json': { body: '{"v":1}', type: 'application/json' },
};

test('install precaches the shell under circlo-<build>; missing optional files are skipped', async () => {
  const w = makeWorld({ files: SITE });
  await w.run('install');
  const cache = w.stores.get('circlo-b1');
  for (const p of ['/index.html', '/offline.html', '/manifest.webmanifest', '/icons/icon-192.png', '/config.js', '/js/app.js']) assert.ok(cache.has(p), p);
  assert.equal(cache.has('/js/pages/browse.js'), false);           // SPA fallback html is not stored under a .js name
  assert.equal(w.state.skipped, false);                            // waits for the user's Reload
});

test('install fails (and retries later) if a core file is missing', async () => {
  const { ['/icons/icon-512.png']: _gone, ...partial } = SITE;
  const w = makeWorld({ files: partial });
  await assert.rejects(w.run('install'));
});

test('activate deletes other circlo caches only, and claims clients', async () => {
  const w = makeWorld({ build: 'b2', files: SITE, existing: { 'circlo-b1': ['/index.html'], 'circlo-b2': [], 'other-app': ['/x'] } });
  await w.run('activate');
  assert.deepEqual([...w.stores.keys()].sort(), ['circlo-b2', 'other-app']);
  assert.equal(w.state.claimed, true);
});

test('SKIP_WAITING message skips waiting', () => {
  const w = makeWorld({ files: SITE });
  w.listeners.message({ data: { type: 'SKIP_WAITING' } });
  assert.equal(w.state.skipped, true);
});

test('never handled: api, functions, cross-origin (Supabase), non-GET, Range, sw.js, /auth/ assets', async () => {
  const w = makeWorld({ files: SITE });
  await w.run('install');
  const before = w.state.fetched.length;
  for (const req of [
    w.request('/api/agents'), w.request('/.netlify/functions/x'), w.request('/auth/confirm?token=1'),
    w.request('/rest/v1/listings', { origin: 'https://abc.supabase.co' }),
    w.request('/storage/v1/object/sign/x', { origin: 'https://abc.supabase.co' }),
    w.request('/storage/v1/object/sign/listing-photos/b/l/p.jpg?token=jwt', { origin: 'https://abc.supabase.co' }),
    w.request('/js/app.js', { method: 'POST' }), w.request('/js/app.js', { headers: { range: 'bytes=0-9' } }), w.request('/sw.js'),
  ]) assert.equal(await w.fetchEvent(req), null, req.url);
  assert.equal(w.state.fetched.length, before);
  assert.equal([...w.stores.get('circlo-b1').keys()].some((k) => /api|supabase|auth\//.test(k)), false);
});

test('navigation: network first, then cached index.html, then offline.html', async () => {
  const w = makeWorld({ files: SITE });
  await w.run('install');
  let res = await w.fetchEvent(w.request('/sell', { mode: 'navigate' }));
  assert.match(await res.text(), /spa fallback/);                  // online: straight from the network
  w.setOnline(false);
  res = await w.fetchEvent(w.request('/listing/42', { mode: 'navigate' }));
  assert.equal(await res.text(), '<html>shell</html>');            // offline: cached /index.html
  res = await w.fetchEvent(w.request('/offline.html', { mode: 'navigate' }));
  assert.equal(await res.text(), '<html>offline</html>');          // a direct visit to the offline page
  w.stores.get('circlo-b1').delete('/index.html');
  res = await w.fetchEvent(w.request('/sell', { mode: 'navigate' }));
  assert.equal(await res.text(), '<html>offline</html>');          // no shell: offline.html
});

test('navigation to /auth/* is network only; offline shows offline.html, never the cached shell', async () => {
  const w = makeWorld({ files: SITE });
  await w.run('install');
  w.setOnline(false);
  const res = await w.fetchEvent(w.request('/auth/callback?code=x', { mode: 'navigate' }));
  assert.equal(await res.text(), '<html>offline</html>');
  assert.equal([...w.stores.get('circlo-b1').keys()].some((k) => k.startsWith('/auth/')), false);
});

test('static assets are cache first and filled on first use', async () => {
  const w = makeWorld({ files: { ...SITE, '/css/new.css': { body: 'a{}', type: 'text/css' } } });
  await w.run('install');
  let res = await w.fetchEvent(w.request('/css/new.css'));
  assert.equal(await res.text(), 'a{}');
  w.setOnline(false);
  res = await w.fetchEvent(w.request('/css/new.css'));
  assert.equal(await res.text(), 'a{}');
  res = await w.fetchEvent(w.request('/js/app.js'));
  assert.equal(await res.text(), 'console.log(1)');
  res = await w.fetchEvent(w.request('/css/never-seen.css'));
  assert.equal(res.type, 'error');
});

test('a missing static file (SPA html with 200) is not cached under its asset name', async () => {
  const w = makeWorld({ files: SITE });
  await w.run('install');
  await w.fetchEvent(w.request('/js/pages/ghost.js'));
  assert.equal(w.stores.get('circlo-b1').has('/js/pages/ghost.js'), false);
});

test('config.js and /data are network first: fresh when online, this build copy when offline', async () => {
  const w = makeWorld({ files: SITE });
  await w.run('install');
  SITE['/data/warm-v16.json'].body = '{"v":2}';
  let res = await w.fetchEvent(w.request('/data/warm-v16.json'));
  assert.equal(await res.text(), '{"v":2}');
  SITE['/data/warm-v16.json'].body = '{"v":1}';
  w.setOnline(false);
  res = await w.fetchEvent(w.request('/data/warm-v16.json'));
  assert.equal(await res.text(), '{"v":2}');                       // the last good copy
  res = await w.fetchEvent(w.request('/config.js'));
  assert.match(await res.text(), /BUILD_ID/);
});

test('a new build starts with an empty config cache, so config.js is never served across builds', async () => {
  const w = makeWorld({ build: 'b2', files: SITE, online: false, existing: { 'circlo-b1': ['/config.js'] } });
  const res = await w.fetchEvent(w.request('/config.js'));
  assert.equal(res.type, 'error');
});

test('the build id is sanitised', async () => {
  const w = makeWorld({ build: 'a%2F..%2Fb', files: SITE });
  await w.run('install');
  assert.ok([...w.stores.keys()].every((k) => /^circlo-[A-Za-z0-9._-]+$/.test(k)));
});
