// Regression test: resolvePlace() with NO injected dependencies must load the real supabase.js, auth.js
// and api.js. A wrong relative path (for example './supabase.js' from public/js/lib/) made every city or
// ZIP search reject. Only the network is stubbed: globalThis.fetch answers the PostgREST request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePlace } from '../../public/js/lib/geocode.js';

const realFetch = globalThis.fetch;
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });

function stubNetwork(rowsFor) {
  const seen = [];
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    seen.push({ url, method: init?.method ?? 'GET' });
    if (url.includes('/rest/v1/geocode_cache')) return json(rowsFor(new URL(url)));
    return json({ message: 'unexpected request in test' }, 500);
  };
  return seen;
}

test.afterEach(() => {
  globalThis.fetch = realFetch;
});

test('a cached ZIP resolves through the real supabase client, with no injected deps', async () => {
  const seen = stubNetwork((url) => {
    assert.equal(url.searchParams.get('query'), 'eq.33127');
    return [{ lat: 25.801, lon: -80.203, label: 'Miami, FL 33127 (demo)' }];
  });
  const out = await resolvePlace('33127');
  assert.deepEqual(out, { lat: 25.801, lon: -80.203, label: 'Miami, FL 33127 (demo)' });
  assert.equal(seen.length, 1);
  assert.match(seen[0].url, /\/rest\/v1\/geocode_cache\?/);
});

test('a cache miss with no session throws sign_in_required, using the real auth module', async () => {
  const seen = stubNetwork(() => []);
  await assert.rejects(resolvePlace('33139'), (e) => e.message === 'sign_in_required');
  // Only the cache read reached the network; no /api/geocode call was made.
  assert.equal(seen.some((s) => s.url.includes('/api/geocode')), false);
});
