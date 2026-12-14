import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { makeRefreshPrices, COOLDOWN_MS } from '../../netlify/functions/refresh-prices.mjs';

// Real BLS v1 answer recorded 2026-12-14: the daily quota was already used up (tests/fixtures/bls/).
const quotaFixture = () => readFile(new URL('../fixtures/bls/timeseries-v1-quota-reached.2026-12-14.json', import.meta.url), 'utf8');

const NOW = new Date('2026-12-14T12:00:00Z');
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });

// SYNTHETIC BLS answer in the documented shape. Values are invented; they only exercise the code paths.
function synthetic(ids, months = 24) {
  const series = ids.map((id) => ({
    seriesID: id,
    data: Array.from({ length: months }, (_, i) => {
      const year = 2026 - Math.floor(i / 12);
      const month = 12 - (i % 12);
      return { year: String(year), period: `M${String(month).padStart(2, '0')}`, value: String(100 + i), footnotes: [{}] };
    }),
  }));
  return { status: 'REQUEST_SUCCEEDED', message: [], Results: { series } };
}

// Fake supabase: from('price_index') chain for the cooldown read, and rpc('upsert_price_index').
function fakeSupabase({ latestFetchedAt = null, rpcError = null, readError = null } = {}) {
  const calls = [];
  const from = () => {
    const b = {
      select() {
        return b;
      },
      order() {
        return b;
      },
      limit() {
        return b;
      },
      async maybeSingle() {
        calls.push({ op: 'select' });
        if (readError) return { data: null, error: readError };
        return { data: latestFetchedAt ? { fetched_at: latestFetchedAt } : null, error: null };
      },
    };
    return b;
  };
  const rpc = async (name, args) => {
    calls.push({ op: 'rpc', name, args });
    if (rpcError) return { data: null, error: rpcError };
    return { data: args.p_rows.length, error: null };
  };
  return { from, rpc, calls };
}

function fakeGuard(sb, { error = null } = {}) {
  const seen = [];
  const guard = async (req, opts) => {
    seen.push(opts);
    if (error) return { error };
    return { user: { id: 'admin', role: 'super_admin' }, supabase: sb };
  };
  guard.seen = seen;
  return guard;
}

const post = () => new Request('https://x.test/api/refresh-prices', { method: 'POST' });

test('only POST is allowed', async () => {
  const handler = makeRefreshPrices({ guard: fakeGuard(fakeSupabase()), now: () => NOW });
  const r = await handler(new Request('https://x.test/api/refresh-prices', { method: 'GET' }));
  assert.equal(r.status, 405);
});

test('the guard requires super_admin, and a non-admin gets the guard error (403)', async () => {
  const guard = fakeGuard(fakeSupabase(), { error: json({ error: 'forbidden', message: 'Not allowed' }, 403) });
  const handler = makeRefreshPrices({ guard, fetchImpl: async () => assert.fail('no BLS call'), now: () => NOW });
  const r = await handler(post());
  assert.equal(r.status, 403);
  assert.deepEqual(guard.seen, [{ role: 'super_admin' }]);
});

test('a refresh within 12 hours of the last one is 429 and does not call BLS', async () => {
  const sb = fakeSupabase({ latestFetchedAt: new Date(NOW.getTime() - 60 * 60 * 1000).toISOString() });
  const handler = makeRefreshPrices({
    guard: fakeGuard(sb),
    fetchImpl: async () => assert.fail('no BLS call during cooldown'),
    now: () => NOW,
  });
  const r = await handler(post());
  assert.equal(r.status, 429);
  const body = await r.json();
  assert.equal(body.error, 'cooldown');
  assert.match(body.message, /12 hours/);
  assert.equal(body.retry_after_s, 11 * 60 * 60);
  assert.equal(r.headers.get('retry-after'), String(11 * 60 * 60));
  assert.equal(sb.calls.some((c) => c.op === 'rpc'), false);
});

test('after 12 hours the refresh runs (cooldown boundary)', async () => {
  const sb = fakeSupabase({ latestFetchedAt: new Date(NOW.getTime() - COOLDOWN_MS).toISOString() });
  const handler = makeRefreshPrices({
    guard: fakeGuard(sb),
    seriesIds: ['WPU081'],
    fetchImpl: async () => json(synthetic(['WPU081'])),
    now: () => NOW,
  });
  assert.equal((await handler(post())).status, 200);
});

test('the BLS request uses v1 without a key, the last two calendar years, and the series list', async () => {
  const sent = [];
  const handler = makeRefreshPrices({
    guard: fakeGuard(fakeSupabase()),
    env: {},
    seriesIds: ['WPU081', 'WPU066'],
    fetchImpl: async (url, init) => {
      sent.push({ url, body: JSON.parse(init.body) });
      return json(synthetic(['WPU081', 'WPU066']));
    },
    now: () => NOW,
  });
  await handler(post());
  assert.equal(sent[0].url, 'https://api.bls.gov/publicAPI/v1/timeseries/data/');
  assert.deepEqual(sent[0].body, { seriesid: ['WPU081', 'WPU066'], startyear: '2025', endyear: '2026' });
});

test('with BLS_API_KEY the function uses v2 and the key stays out of the response', async () => {
  const sent = [];
  const handler = makeRefreshPrices({
    guard: fakeGuard(fakeSupabase()),
    env: { BLS_API_KEY: 'KEY-VALUE-123' },
    seriesIds: ['WPU081'],
    fetchImpl: async (url, init) => {
      sent.push({ url, body: JSON.parse(init.body) });
      return json(synthetic(['WPU081']));
    },
    now: () => NOW,
  });
  const r = await handler(post());
  assert.equal(sent[0].url, 'https://api.bls.gov/publicAPI/v2/timeseries/data/');
  assert.equal(sent[0].body.registrationkey, 'KEY-VALUE-123');
  assert.doesNotMatch(await r.text(), /KEY-VALUE-123/);
});

test('success writes the rows through upsert_price_index and reports the counts', async () => {
  const sb = fakeSupabase();
  const handler = makeRefreshPrices({
    guard: fakeGuard(sb),
    env: {},
    seriesIds: ['WPU081', 'WPU0661'],
    fetchImpl: async () => json(synthetic(['WPU081'])),
    now: () => NOW,
  });
  const r = await handler(post());
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.rows_upserted, 24);
  assert.equal(body.series_count, 1);
  assert.deepEqual(body.missing_series, ['WPU0661']);
  assert.equal(body.fetched_at, NOW.toISOString());
  const rpc = sb.calls.find((c) => c.op === 'rpc');
  assert.equal(rpc.name, 'upsert_price_index');
  assert.deepEqual(rpc.args.p_rows[0], { series_id: 'WPU081', period: '2026-12', value: 100 });
  assert.ok(rpc.args.p_rows.every((row) => Object.keys(row).sort().join() === 'period,series_id,value'));
});

test('more than 500 rows are written in chunks of at most 500', async () => {
  const ids = Array.from({ length: 30 }, (_, i) => `WPU9${String(i).padStart(3, '0')}`);
  const sb = fakeSupabase();
  const handler = makeRefreshPrices({
    guard: fakeGuard(sb),
    env: {},
    seriesIds: ids,
    fetchImpl: async () => json(synthetic(ids)),
    now: () => NOW,
  });
  const r = await handler(post());
  const body = await r.json();
  const sizes = sb.calls.filter((c) => c.op === 'rpc').map((c) => c.args.p_rows.length);
  assert.deepEqual(sizes, [500, 220]);
  assert.equal(body.rows_upserted, 720);
  assert.equal(body.series_count, 30);
});

test('the recorded BLS quota answer is 429 rate_limited and nothing is written', async () => {
  const sb = fakeSupabase();
  const handler = makeRefreshPrices({
    guard: fakeGuard(sb),
    env: {},
    seriesIds: ['WPU081'],
    fetchImpl: async () => new Response(await quotaFixture(), { status: 200 }),
    now: () => NOW,
  });
  const r = await handler(post());
  assert.equal(r.status, 429);
  assert.equal((await r.json()).error, 'rate_limited');
  assert.equal(sb.calls.some((c) => c.op === 'rpc'), false);
});

test('a BLS HTTP error is 502 and nothing is written', async () => {
  const sb = fakeSupabase();
  const handler = makeRefreshPrices({
    guard: fakeGuard(sb),
    env: {},
    seriesIds: ['WPU081'],
    fetchImpl: async () => new Response('', { status: 503 }),
    now: () => NOW,
  });
  const r = await handler(post());
  assert.equal(r.status, 502);
  assert.equal((await r.json()).error, 'upstream_error');
  assert.equal(sb.calls.some((c) => c.op === 'rpc'), false);
});

test('a BLS answer with no values is 502 and the prices are not changed', async () => {
  const sb = fakeSupabase();
  const handler = makeRefreshPrices({
    guard: fakeGuard(sb),
    env: {},
    seriesIds: ['WPU0661'],
    fetchImpl: async () => json({ status: 'REQUEST_SUCCEEDED', message: ['Series does not exist for Series WPU0661'], Results: { series: [] } }),
    now: () => NOW,
  });
  const r = await handler(post());
  assert.equal(r.status, 502);
  assert.equal(sb.calls.some((c) => c.op === 'rpc'), false);
});

test('an RPC refusal goes through pgError (42501 becomes 403)', async () => {
  const handler = makeRefreshPrices({
    guard: fakeGuard(fakeSupabase({ rpcError: { code: '42501', message: 'not allowed' } })),
    env: {},
    seriesIds: ['WPU081'],
    fetchImpl: async () => json(synthetic(['WPU081'])),
    now: () => NOW,
  });
  const r = await handler(post());
  assert.equal(r.status, 403);
  assert.equal((await r.json()).error, 'forbidden');
});

test('a read error on the cooldown check goes through pgError', async () => {
  const handler = makeRefreshPrices({
    guard: fakeGuard(fakeSupabase({ readError: { code: '42501', message: 'denied' } })),
    env: {},
    seriesIds: ['WPU081'],
    fetchImpl: async () => assert.fail('no BLS call'),
    now: () => NOW,
  });
  assert.equal((await handler(post())).status, 403);
});

test('a network timeout to BLS is 502', async () => {
  const handler = makeRefreshPrices({
    guard: fakeGuard(fakeSupabase()),
    env: {},
    seriesIds: ['WPU081'],
    fetchImpl: async () => {
      throw new Error('aborted');
    },
    now: () => NOW,
  });
  assert.equal((await handler(post())).status, 502);
});

test('no Authorization header: 401 from the guard, and BLS is not called', async () => {
  const guard = async (req) => {
    if (!req.headers.get('authorization')) return { error: json({ error: 'unauthenticated', message: 'Sign in to continue.' }, 401) };
    return { user: { id: 'admin', role: 'super_admin' }, supabase: fakeSupabase() };
  };
  const handler = makeRefreshPrices({ guard, fetchImpl: async () => assert.fail('no BLS call'), now: () => NOW });
  const r = await handler(post());
  assert.equal(r.status, 401);
  assert.equal((await r.json()).error, 'unauthenticated');
});

test('a bad token: 401 from the guard, and BLS is not called', async () => {
  const guard = async (req) => {
    if (req.headers.get('authorization') !== 'Bearer good-token') return { error: json({ error: 'unauthenticated', message: 'Session expired, sign in again.' }, 401) };
    return { user: { id: 'admin', role: 'super_admin' }, supabase: fakeSupabase() };
  };
  const handler = makeRefreshPrices({ guard, fetchImpl: async () => assert.fail('no BLS call'), now: () => NOW });
  const bad = new Request('https://x.test/api/refresh-prices', { method: 'POST', headers: { authorization: 'Bearer forged' } });
  const r = await handler(bad);
  assert.equal(r.status, 401);
});
