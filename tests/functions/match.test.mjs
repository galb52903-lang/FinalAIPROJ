import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch } from '../../netlify/functions/match.mjs';

const NEED_ID = '11111111-1111-4111-8111-111111111111';
const BIZ = '22222222-2222-4222-8222-222222222222';
const MIAMI = { lat: 25.77427, lon: -80.19366 };
const BEACH = { lat: 25.79065, lon: -80.13005 };
const weights = { material: 30, distance: 20, quantity: 15, price: 15, condition: 10, trust: 5, timing: 5 };
const warm = { HDPE: { source_reduction: -1.4192980914359248, recycling: -0.7584501948193252, landfilling: 0.020254519141196047 } };
const series = { materials: { HDPE: { series_id: 'WPU066', match: 'proxy' } } };
const NOW = new Date('2026-12-14T12:00:00Z');

const need = { id: NEED_ID, business_id: BIZ, category: 'plastic', subtype: 'HDPE', qty_min: 500, qty_max: 2000, unit: 'lbs', max_distance_mi: 40, budget: 400, wanted_by: '2027-01-15' };
const L = (id, o = {}) => ({ id, business_id: `b-${id}`, status: 'published', category: 'plastic', subtype: 'HDPE', title: `HDPE ${id}`, condition: 'used_good',
  quantity: 1200, unit: 'lbs', weight_lbs: null, price: 0.25, price_unit: 'lbs', warm_material: 'HDPE', hazard_flag: false, ...BEACH,
  pickup_from: '2027-01-02', expires_at: '2027-02-01', created_at: '2026-12-10T00:00:00Z', business: { lat: null, lon: null, verification: 'verified' }, ...o });

// A fake user-JWT client. It records every query so the test can check what was asked.
function fakeDb({ needRow = need, business = MIAMI, listings = [L('a')], index = [], errors = {} } = {}) {
  const calls = [];
  const from = (table) => {
    const q = { table, filters: [] };
    calls.push(q);
    const result = () => {
      if (errors[table]) return { data: null, error: errors[table] };
      if (table === 'needs') return { data: needRow, error: null };
      if (table === 'businesses') return { data: business, error: null };
      if (table === 'listings') return { data: listings, error: null };
      if (table === 'price_index') return { data: index, error: null };
      throw new Error(`unexpected table ${table}`);
    };
    const b = {
      select: () => b,
      eq: (c, v) => { q.filters.push(['eq', c, v]); return b; },
      neq: (c, v) => { q.filters.push(['neq', c, v]); return b; },
      order: () => b,
      in: (c, v) => { q.filters.push(['in', c, v]); return b; },
      limit: (n) => { q.limit = n; return Promise.resolve(result()); },
      maybeSingle: () => Promise.resolve(result()),
    };
    return b;
  };
  return { from, calls };
}

const req = (body, { method = 'POST', raw } = {}) => new Request('http://x/api/match', { method, headers: { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : raw ?? JSON.stringify(body) });
const build = (db, { guardError, loadData } = {}) => makeMatch({
  guard: async () => (guardError ? { error: guardError } : { user: { id: 'u1', role: 'user' }, supabase: db }),
  loadData: loadData ?? (async () => ({ weights, warm, series })),
  now: () => NOW,
});

test('200: ranked results with reasons, price insight and CO2e; checks the query filters', async () => {
  const db = fakeDb({ listings: [L('far', { lat: 26.12231, lon: -80.14338, verification: 'none', business: { verification: 'none' } }), L('a')] });
  const res = await build(db)(req({ need_id: NEED_ID }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.equal(body.need_id, NEED_ID);
  assert.deepEqual(body.origin, MIAMI);
  assert.equal(body.results[0].listing_id, 'a');
  assert.equal(body.results[0].score, 95);
  assert.equal(body.results[0].reasons.length, 3);
  assert.deepEqual(Object.keys(body.results[0]).sort(), ['category', 'co2e_avoided_t', 'distance_mi', 'listing_id', 'price', 'price_insight', 'price_unit', 'quantity', 'reasons', 'score', 'subtype', 'title', 'unit'].sort());
  assert.deepEqual(body.results[0].price_insight, { label: null, ppi_change_pct: null, ppi_match: null });
  // 1200 lbs = 0.6 short tons x (0.0203 + 1.4193) = 0.8638 t CO2e
  assert.ok(Math.abs(body.results[0].co2e_avoided_t - 0.6 * (0.020254519141196047 + 1.4192980914359248)) < 1e-9);
  assert.ok(body.results[1].score < body.results[0].score);
  const lq = db.calls.find((c) => c.table === 'listings');
  assert.deepEqual(lq.filters, [['eq', 'status', 'published'], ['eq', 'hazard_flag', false], ['eq', 'category', 'plastic'], ['neq', 'business_id', BIZ]]);
  assert.equal(lq.limit, 500);
});

test('limit is honoured; own coordinates fall back to the business; unplaceable listings are skipped', async () => {
  const many = [L('a'), L('b'), L('c', { lat: null, lon: null, business: { lat: BEACH.lat, lon: BEACH.lon, verification: 'email' } }), L('d', { lat: null, lon: null })];
  const body = await (await build(fakeDb({ listings: many }))(req({ need_id: NEED_ID, limit: 2 }))).json();
  assert.equal(body.results.length, 2);
  const all = await (await build(fakeDb({ listings: many }))(req({ need_id: NEED_ID }))).json();
  assert.deepEqual(all.results.map((r) => r.listing_id).sort(), ['a', 'b', 'c']);
});

test('price insight shows the PPI trend and a label when 5 comparables exist; CO2e is null without a WARM factor', async () => {
  const comps = [1, 2, 3, 4, 5].map((i) => L(`c${i}`, { price: 0.4, ...MIAMI }));
  const index = [{ series_id: 'WPU066', period: '2026-10', value: 120 }, { series_id: 'WPU066', period: '2025-10', value: 100 }];
  const db = fakeDb({ listings: [L('cheap', { price: 0.2, warm_material: null, subtype: 'HDPE' }), ...comps], index });
  const body = await (await build(db, { loadData: async () => ({ weights, warm: {}, series }) })(req({ need_id: NEED_ID }))).json();
  const cheap = body.results.find((r) => r.listing_id === 'cheap');
  assert.equal(cheap.price_insight.label, 'below');
  assert.ok(Math.abs(cheap.price_insight.ppi_change_pct - 20) < 1e-9);
  assert.equal(cheap.price_insight.ppi_match, 'proxy');
  assert.equal(cheap.co2e_avoided_t, null);
  assert.ok(db.calls.some((c) => c.table === 'price_index' && c.filters[0][2][0] === 'WPU066'));
});

test('no mapped series for the shown materials means no price_index query', async () => {
  const db = fakeDb();
  await build(db, { loadData: async () => ({ weights, warm, series: {} }) })(req({ need_id: NEED_ID }));
  assert.ok(!db.calls.some((c) => c.table === 'price_index'));
});

test('empty candidate list gives an empty result, not an error', async () => {
  const body = await (await build(fakeDb({ listings: [] }))(req({ need_id: NEED_ID }))).json();
  assert.deepEqual(body.results, []);
});

test('listings null from the database is treated as empty', async () => {
  const body = await (await build(fakeDb({ listings: null }))(req({ need_id: NEED_ID }))).json();
  assert.deepEqual(body.results, []);
});

test('400 needs_location when the business has no coordinates (or no row)', async () => {
  for (const business of [{ lat: null, lon: null }, null]) {
    const res = await build(fakeDb({ business }))(req({ need_id: NEED_ID }));
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'needs_location');
  }
});

test('404 when RLS hides the need', async () => {
  const res = await build(fakeDb({ needRow: null }))(req({ need_id: NEED_ID }));
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, 'not_found');
});

test('400 for bad input', async () => {
  const h = build(fakeDb());
  for (const body of [{}, { need_id: 'nope' }, { need_id: NEED_ID, limit: 0 }, { need_id: NEED_ID, limit: 51 }, { need_id: NEED_ID, limit: 2.5 }, { need_id: NEED_ID, limit: '5' }]) {
    const res = await h(req(body));
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal((await res.json()).error, 'bad_request');
  }
  assert.equal((await h(req(null, { raw: 'not json' }))).status, 400);
  assert.equal((await h(req(null, { raw: '[]' }))).status, 400);
});

test('405 for GET, and the guard error is returned untouched', async () => {
  const res = await build(fakeDb())(req(null, { method: 'GET' }));
  assert.equal(res.status, 405);
  const denied = new Response('{"error":"unauthenticated"}', { status: 401 });
  assert.equal((await build(fakeDb(), { guardError: denied })(req({ need_id: NEED_ID }))).status, 401);
});

test('the guard runs before the body is read', async () => {
  let guardSaw = null;
  const h = makeMatch({ guard: async (r, o) => { guardSaw = o; return { error: new Response('x', { status: 403 }) }; }, loadData: async () => ({}) });
  const res = await h(req({ need_id: NEED_ID }));
  assert.equal(res.status, 403);
  assert.equal(guardSaw.role, 'user');
});

test('database errors map through pgError; unexpected errors are a generic 500 with no details', async () => {
  for (const table of ['needs', 'businesses', 'listings']) {
    const res = await build(fakeDb({ errors: { [table]: { code: '42501', message: 'secret detail' } } }))(req({ need_id: NEED_ID }));
    assert.equal(res.status, 403, table);
    assert.doesNotMatch(await res.text(), /secret detail/);
  }
  const pi = await build(fakeDb({ errors: { price_index: { code: '42501' } } }))(req({ need_id: NEED_ID }));
  assert.equal(pi.status, 403);
  const boom = await build(fakeDb(), { loadData: async () => { throw new Error('bundle broke: /secret/path'); } })(req({ need_id: NEED_ID }));
  assert.equal(boom.status, 500);
  assert.doesNotMatch(await boom.text(), /secret/);
  const badWeights = await build(fakeDb(), { loadData: async () => ({ weights: { ...weights, material: 99 }, warm, series }) })(req({ need_id: NEED_ID }));
  assert.equal(badWeights.status, 500);
});

test('real data files load from data/ (weights from data/match-weights.json)', async () => {
  const { loadStaticData } = await import('../../netlify/functions/match.mjs');
  const d = await loadStaticData();
  assert.equal(Object.values(d.weights).reduce((a, b) => a + b, 0), 100);
  assert.ok(d.warm['Dimensional Lumber']);
  assert.ok(d.series.materials.HDPE);
});

test('missing, invalid or wrongly shaped data files throw; the handler answers a clean 500', async () => {
  const { mkdtempSync, writeFileSync, mkdirSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { loadStaticData } = await import('../../netlify/functions/match.mjs');
  const empty = mkdtempSync(join(tmpdir(), 'circlo-data-'));
  await assert.rejects(loadStaticData({ dirs: [empty] }), /not found/);
  const bad = mkdtempSync(join(tmpdir(), 'circlo-data-'));
  writeFileSync(join(bad, 'match-weights.json'), '{nope');
  writeFileSync(join(bad, 'warm-v16.json'), '{}');
  writeFileSync(join(bad, 'bls-series.json'), '{}');
  await assert.rejects(loadStaticData({ dirs: [bad] }), /not valid JSON/);
  const shape = mkdtempSync(join(tmpdir(), 'circlo-data-'));
  writeFileSync(join(shape, 'match-weights.json'), '{"weights":{}}');
  writeFileSync(join(shape, 'warm-v16.json'), '{}');
  writeFileSync(join(shape, 'bls-series.json'), '{"materials":{}}');
  await assert.rejects(loadStaticData({ dirs: [shape] }), /no factors/);
  writeFileSync(join(shape, 'warm-v16.json'), '{"factors":{}}');
  writeFileSync(join(shape, 'bls-series.json'), '{}');
  await assert.rejects(loadStaticData({ dirs: [shape] }), /no materials/);
  writeFileSync(join(shape, 'match-weights.json'), '{}');
  await assert.rejects(loadStaticData({ dirs: [shape] }), /no weights/);
  // falls through to a later directory that has the file
  const second = mkdtempSync(join(tmpdir(), 'circlo-data-'));
  mkdirSync(second, { recursive: true });
  writeFileSync(join(second, 'match-weights.json'), JSON.stringify({ weights }));
  writeFileSync(join(second, 'warm-v16.json'), JSON.stringify({ factors: warm }));
  writeFileSync(join(second, 'bls-series.json'), JSON.stringify(series));
  assert.deepEqual((await loadStaticData({ dirs: [empty, second] })).weights, weights);
  // the handler, with the real loader pointed at nothing
  const h = build(fakeDb(), { loadData: () => loadStaticData({ dirs: [empty] }) });
  const res = await h(req({ need_id: NEED_ID }));
  assert.equal(res.status, 500);
  const body = await res.json();
  assert.equal(body.error, 'internal_error');
  assert.doesNotMatch(JSON.stringify(body), /data|circlo-data|not found/);
});
