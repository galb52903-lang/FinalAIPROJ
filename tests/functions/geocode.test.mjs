import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { makeGeocode } from '../../netlify/functions/geocode.mjs';

// Real Open-Meteo answers recorded 2026-12-14 (tests/fixtures/open-meteo/). The network is never used.
const fixture = (name) => readFile(new URL(`../fixtures/open-meteo/${name}`, import.meta.url), 'utf8');
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });

// A fake of the supabase-js calls this function makes: from(table).select().eq().maybeSingle() and rpc(name, args).
function fakeSupabase({ cacheRow = null, cacheError = null, rpcResult = null } = {}) {
  const calls = [];
  const from = (table) => {
    const q = { table, filters: {} };
    const b = {
      select(cols) {
        q.cols = cols;
        return b;
      },
      eq(col, val) {
        q.filters[col] = val;
        return b;
      },
      async maybeSingle() {
        calls.push({ op: 'select', ...q });
        return cacheError ? { data: null, error: cacheError } : { data: cacheRow, error: null };
      },
    };
    return b;
  };
  const rpc = async (name, args) => {
    calls.push({ op: 'rpc', name, args });
    return rpcResult ?? { data: { query: args.p_query, lat: args.p_lat, lon: args.p_lon, label: args.p_label }, error: null };
  };
  return { from, rpc, calls };
}

function fakeGuard(sb, { error = null, role = 'user' } = {}) {
  const seen = [];
  const guard = async (req, opts) => {
    seen.push(opts);
    if (error) return { error };
    return { user: { id: 'u1', role }, supabase: sb };
  };
  guard.seen = seen;
  return guard;
}

const post = (body) => new Request('https://x.test/api/geocode', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
const omFetch = (text, status = 200) => async () => new Response(text, { status, headers: { 'content-type': 'application/json' } });

test('only POST is allowed', async () => {
  const handler = makeGeocode({ guard: fakeGuard(fakeSupabase()) });
  const r = await handler(new Request('https://x.test/api/geocode', { method: 'GET' }));
  assert.equal(r.status, 405);
  assert.equal(r.headers.get('allow'), 'POST');
});

test('the guard runs first and its error is returned unchanged (401 for anonymous callers)', async () => {
  const guardErr = json({ error: 'unauthenticated', message: 'Sign in again.' }, 401);
  let fetched = false;
  const handler = makeGeocode({
    guard: fakeGuard(fakeSupabase(), { error: guardErr }),
    fetchImpl: async () => {
      fetched = true;
    },
  });
  const r = await handler(post('{"query":"33127"}'));
  assert.equal(r.status, 401);
  assert.equal(fetched, false);
});

test('the guard requires the user role (signed-in, not anonymous)', async () => {
  const guard = fakeGuard(fakeSupabase(), { error: json({ error: 'unauthenticated' }, 401) });
  await makeGeocode({ guard })(post('{"query":"33127"}'));
  assert.deepEqual(guard.seen, [{ role: 'user' }]);
});

test('invalid bodies and queries are 400 bad_request', async () => {
  const handler = makeGeocode({ guard: fakeGuard(fakeSupabase()), fetchImpl: omFetch('{}') });
  for (const body of ['', 'nope', '[]', '{}', '{"query":5}', '{"query":" a "}', JSON.stringify({ query: 'x'.repeat(101) })]) {
    const r = await handler(post(body || undefined));
    assert.equal(r.status, 400, body);
    assert.equal((await r.json()).error, 'bad_request', body);
  }
});

test('a cached ZIP is returned from geocode_cache with cached: true, and Open-Meteo is not called', async () => {
  const sb = fakeSupabase({ cacheRow: { lat: 25.801, lon: -80.203, label: 'Miami, FL 33127 (demo)' } });
  let fetched = false;
  const handler = makeGeocode({
    guard: fakeGuard(sb),
    fetchImpl: async () => {
      fetched = true;
    },
  });
  const r = await handler(post('{"query":" 33127 "}'));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { query: '33127', lat: 25.801, lon: -80.203, label: 'Miami, FL 33127 (demo)', cached: true });
  assert.equal(fetched, false);
  assert.deepEqual(sb.calls[0], { op: 'select', table: 'geocode_cache', filters: { query: '33127' }, cols: 'lat, lon, label' });
});

test('a cache miss calls Open-Meteo, stores the result with cache_geocode, and returns cached: false', async () => {
  const sb = fakeSupabase();
  const seen = [];
  const handler = makeGeocode({
    guard: fakeGuard(sb),
    fetchImpl: async (url) => {
      seen.push(new URL(url).searchParams.get('name'));
      return new Response(await fixture('search-33127.2026-12-14.json'), { status: 200 });
    },
  });
  const r = await handler(post('{"query":"33127"}'));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { query: '33127', lat: 25.77427, lon: -80.19366, label: 'Miami, Florida', cached: false });
  assert.deepEqual(seen, ['33127']);
  const rpc = sb.calls.find((c) => c.op === 'rpc');
  assert.deepEqual(rpc, {
    op: 'rpc',
    name: 'cache_geocode',
    args: { p_query: '33127', p_lat: 25.77427, p_lon: -80.19366, p_label: 'Miami, Florida' },
  });
});

test('the stored row wins when another caller cached the query first', async () => {
  const sb = fakeSupabase({
    rpcResult: { data: { query: 'miami', lat: 25.7, lon: -80.1, label: 'Stored earlier' }, error: null },
  });
  const handler = makeGeocode({ guard: fakeGuard(sb), fetchImpl: omFetch(await fixture('search-33127.2026-12-14.json')) });
  const r = await handler(post('{"query":"Miami"}'));
  assert.deepEqual(await r.json(), { query: 'miami', lat: 25.7, lon: -80.1, label: 'Stored earlier', cached: false });
});

test('a failed cache write still returns the coordinates', async () => {
  const sb = fakeSupabase({ rpcResult: { data: null, error: { code: '42501', message: 'nope' } } });
  const handler = makeGeocode({ guard: fakeGuard(sb), fetchImpl: omFetch(await fixture('search-33127.2026-12-14.json')) });
  const r = await handler(post('{"query":"33127"}'));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).lat, 25.77427);
});

test('no match is 404 not_found with a plain message', async () => {
  const handler = makeGeocode({ guard: fakeGuard(fakeSupabase()), fetchImpl: omFetch(await fixture('search-no-match.2026-12-14.json')) });
  const r = await handler(post('{"query":"zzzz-no-such-place"}'));
  assert.equal(r.status, 404);
  const body = await r.json();
  assert.equal(body.error, 'not_found');
  assert.match(body.message, /couldn't find/);
});

test('an Open-Meteo error is 502 upstream_error and the body does not leak the upstream URL', async () => {
  const handler = makeGeocode({ guard: fakeGuard(fakeSupabase()), fetchImpl: omFetch('', 500) });
  const r = await handler(post('{"query":"33127"}'));
  assert.equal(r.status, 502);
  const text = await r.text();
  assert.match(text, /upstream_error/);
  assert.doesNotMatch(text, /geocoding-api|open-meteo\.com/);
});

test('an Open-Meteo 429 is 429 rate_limited', async () => {
  const handler = makeGeocode({ guard: fakeGuard(fakeSupabase()), fetchImpl: omFetch('', 429) });
  const r = await handler(post('{"query":"33127"}'));
  assert.equal(r.status, 429);
  assert.equal((await r.json()).error, 'rate_limited');
});

test('a timeout is 502 and no cache row is written', async () => {
  const sb = fakeSupabase();
  const handler = makeGeocode({
    guard: fakeGuard(sb),
    fetchImpl: async () => {
      throw new Error('aborted');
    },
  });
  const r = await handler(post('{"query":"33127"}'));
  assert.equal(r.status, 502);
  assert.equal(sb.calls.some((c) => c.op === 'rpc'), false);
});

test('a cache read error goes through pgError (a 403 from RLS becomes forbidden)', async () => {
  const handler = makeGeocode({ guard: fakeGuard(fakeSupabase({ cacheError: { code: '42501', message: 'denied' } })), fetchImpl: omFetch('{}') });
  const r = await handler(post('{"query":"33127"}'));
  assert.equal(r.status, 403);
  assert.equal((await r.json()).error, 'forbidden');
});
