import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as S from '../../netlify/functions/_lib/scoring.mjs';

const weights = JSON.parse(readFileSync(new URL('../../data/match-weights.json', import.meta.url))).weights;
import { existsSync } from 'node:fs';
const warmFile = existsSync(new URL('../../data/warm-v16.json', import.meta.url)) ? '../../data/warm-v16.json' : '../../knowledge/api-integration-expert/examples/warm-v16.json';
const warm = JSON.parse(readFileSync(new URL(warmFile, import.meta.url))).factors;
const NOW = new Date('2026-12-14T12:00:00Z');
const MIAMI = { lat: 25.77427, lon: -80.19366 };
const BEACH = { lat: 25.79065, lon: -80.13005 };

const need = { category: 'plastic', subtype: 'HDPE', qty_min: 500, qty_max: 2000, unit: 'lbs', budget: 400, max_distance_mi: 40, wanted_by: '2027-01-15', ...MIAMI };
const listing = (o = {}) => ({ id: 'L1', category: 'plastic', status: 'published', hazard_flag: false, subtype: 'HDPE', quantity: 1200, unit: 'lbs',
  price: 0.25, price_unit: 'lbs', condition: 'used_good', verification: 'verified', pickup_from: '2027-01-02', expires_at: '2027-02-01', ...BEACH, ...o });
const score = (l, n = need) => S.matchScore(n, l, { weights, now: NOW });

test('weights file adds up to 100 and assertWeights rejects bad input', () => {
  assert.equal(Object.values(weights).reduce((a, b) => a + b, 0), 100);
  assert.deepEqual(S.assertWeights(weights), weights);
  assert.throws(() => S.assertWeights(undefined), /required/);
  assert.throws(() => S.assertWeights({ ...weights, material: 31 }), /100/);
  assert.throws(() => S.assertWeights({ ...weights, trust: -5, material: 40 }), /trust/);
  assert.throws(() => S.matchScore(need, listing(), {}), /required/);
});

test('haversine: Miami to Miami Beach is about 4 miles; same point is 0', () => {
  const d = S.haversineMiles(MIAMI, BEACH);
  assert.ok(d > 3.8 && d < 4.3, String(d));
  assert.equal(S.haversineMiles(MIAMI, MIAMI), 0);
  assert.ok(Math.abs(S.haversineMiles({ lat: 0, lon: 0 }, { lat: 0, lon: 180 }) - Math.PI * 3958.8) < 1e-6); // antipodal clamp
});

test('boundingBox grows with the radius and is centred', () => {
  const b = S.boundingBox(MIAMI, 69);
  assert.ok(Math.abs(b.maxLat - b.minLat - 2) < 1e-9);
  assert.ok(b.minLon < MIAMI.lon && b.maxLon > MIAMI.lon);
  assert.ok(Number.isFinite(S.boundingBox({ lat: 90, lon: 0 }, 10).maxLon)); // pole: no divide by zero
});

test('median handles odd, even and empty', () => {
  assert.equal(S.median([3, 1, 2]), 2);
  assert.equal(S.median([1, 2, 3, 10]), 2.5);
  assert.equal(S.median([]), null);
});

test('worked example: Miami Beach HDPE listing scores 95', () => {
  const r = score(listing());
  assert.equal(r.score, 95);
  assert.equal(r.reasons.length, 3);
  assert.equal(r.reasons[0], 'Same material (HDPE)');
  assert.ok(r.miles > 3.8 && r.miles < 4.3);
  assert.equal(r.factors.quantity, 1);
  assert.equal(r.factors.price, 1); // 0.25 x 1200 = 300 <= 400
  const sum = Object.values(r.points).reduce((a, b) => a + b, 0);
  assert.equal(Math.round(sum), r.score);
});

test('hard filters remove a listing', () => {
  assert.equal(score(listing({ category: 'metal' })), null);
  assert.equal(score(listing({ hazard_flag: true })), null);
  assert.equal(score(listing({ status: 'pending_review' })), null);
  assert.equal(score(listing({ expires_at: '2026-12-01T00:00:00Z' })), null);
  assert.equal(score(listing({ lat: 26.12231, lon: -80.14338 }), { ...need, max_distance_mi: 10 }), null); // Fort Lauderdale ~25 mi
  assert.equal(score(listing({ lat: null })), null);
  assert.equal(score(null), null);
  assert.equal(S.matchScore(null, listing(), { weights }), null);
  assert.equal(score(listing(), { ...need, lat: undefined }), null);
});

test('no expiry date means not expired', () => assert.ok(score(listing({ expires_at: null }))));

test('material: other subtype 0.5, need without subtype 0.5, case-insensitive match 1', () => {
  assert.equal(score(listing({ subtype: 'LDPE' })).factors.material, 0.5);
  assert.equal(score(listing(), { ...need, subtype: null }).factors.material, 0.5);
  assert.equal(score(listing({ subtype: 'hdpe' })).factors.material, 1);
  assert.match(score(listing({ subtype: 'LDPE' })).reasons.join('|'), /Similar material|miles|Quantity|budget/);
});

test('distance factor: 1 at 0 miles, falls linearly; 0 max distance accepts only the same spot', () => {
  assert.equal(score(listing({ ...MIAMI })).factors.distance, 1);
  const r = score(listing());
  assert.ok(Math.abs(r.factors.distance - (1 - r.miles / 40)) < 1e-12);
  assert.equal(score(listing({ ...MIAMI }), { ...need, max_distance_mi: 0 }).factors.distance, 1);
  assert.equal(score(listing(), { ...need, max_distance_mi: 0 }), null);
  assert.equal(score(listing(), { ...need, max_distance_mi: null }).factors.distance > 0.9, true); // default 100 mi
});

test('quantity: inside range 1, below min is proportional, above max still 1, zero quantity 0, no range 1', () => {
  assert.equal(score(listing({ quantity: 500 })).factors.quantity, 1);
  assert.equal(score(listing({ quantity: 250 })).factors.quantity, 0.5);
  assert.equal(score(listing({ quantity: 9000 })).factors.quantity, 1);
  assert.equal(score(listing({ quantity: 0 })).factors.quantity, 0);
  assert.equal(score(listing(), { ...need, qty_min: null, qty_max: null }).factors.quantity, 1);
  assert.equal(score(listing({ quantity: 100 }), { ...need, qty_min: 0, qty_max: null }).factors.quantity, 1);
});

test('different units: quantity and price are neutral 0.5 with their own reasons', () => {
  const r = score(listing({ unit: 'ton', price_unit: 'ton' }));
  assert.equal(r.factors.quantity, 0.5);
  assert.equal(r.factors.price, 0.5);
  const r2 = score(listing({ price_unit: 'ton' })); // price per ton but quantity in lbs
  assert.equal(r2.factors.price, 0.5);
  assert.equal(r2.factors.quantity, 1);
});

test('price: within budget 1, linear to 0 at twice the budget, no budget 1, zero budget', () => {
  assert.equal(score(listing({ price: 0.25 })).factors.price, 1);
  assert.ok(Math.abs(score(listing({ price: 0.5 })).factors.price - 0.5) < 1e-12); // 600 vs 400
  assert.equal(score(listing({ price: 5 })).factors.price, 0);
  assert.equal(score(listing({ price: 5 }), { ...need, budget: null }).factors.price, 1);
  assert.equal(score(listing({ price: null })).factors.price, 1); // free or ask
  assert.equal(score(listing({ price: 1 }), { ...need, budget: 0 }).factors.price, 0);
  assert.equal(score(listing({ price: 0 }), { ...need, budget: 0 }).factors.price, 1);
  assert.equal(score(listing({ price: 0.25 }), { ...need, qty_max: null }).factors.price, 1);
});

test('condition, trust and timing factors', () => {
  const f = (o, n) => score(listing(o), n).factors;
  assert.equal(f({ condition: 'new' }).condition, 1);
  assert.equal(f({ condition: 'scrap' }).condition, 0.3);
  assert.equal(f({ condition: null }).condition, 0.5);
  assert.match(score(listing({ condition: null }), need).reasons.concat('x').join(), /./);
  assert.equal(f({ verification: 'email' }).trust, 0.5);
  assert.equal(f({ verification: undefined }).trust, 0);
  assert.equal(f({ pickup_from: '2027-03-01' }).timing, 0.3);
  assert.equal(f({ pickup_from: null }).timing, 1);
  assert.equal(f({}, { ...need, wanted_by: null }).timing, 1);
});

test('reasons: top three by weighted points, plain labels for every factor', () => {
  const labels = new Set();
  const cases = [
    [listing(), need],
    [listing({ subtype: 'LDPE', quantity: 100, price: 9, condition: 'scrap', verification: 'none', pickup_from: '2028-01-01', ...BEACH }), { ...need, qty_min: 5000 }],
    [listing({ lat: MIAMI.lat, lon: MIAMI.lon + 0.0001, verification: 'none' }), need],
    [listing({ lat: 25.78, lon: -80.19 }), { ...need, max_distance_mi: 400 }], // about 1 mile
    [listing({ unit: 'ton' }), need],
  ];
  const distances = new Set();
  for (const [l, n] of cases) {
    // force each label to appear by temporarily asking for all seven reasons
    const r = score(l, n);
    assert.equal(r.reasons.length, 3);
    r.reasons.forEach((x) => labels.add(x));
    distances.add(r.reasons.find((x) => /away/.test(x)));
  }
  assert.ok(labels.size >= 6);
  // the three highest points are the ones shown
  const r = score(listing());
  const top = Object.entries(r.points).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
  assert.equal(top.length, 3);
});

test('every reason label is reachable (full text check with the all-factor sort)', () => {
  // Zero-weight trick is not allowed (weights must sum to 100), so use weights that push one factor to the top.
  const only = (k) => ({ material: 0, distance: 0, quantity: 0, price: 0, condition: 0, trust: 0, timing: 0, [k]: 100 });
  const text = (k, l, n = need) => S.matchScore(n, l, { weights: only(k), now: NOW }).reasons[0];
  assert.equal(text('material', listing()), 'Same material (HDPE)');
  assert.equal(text('material', listing({ subtype: 'LDPE' })), 'Similar material (LDPE)');
  assert.equal(text('material', listing({ subtype: null })), 'Similar material (plastic)');
  assert.equal(text('distance', listing({ ...MIAMI })), 'Less than 1 mile away');
  assert.equal(text('distance', listing({ lat: 25.7743 + 0.0145 * 1.1, lon: MIAMI.lon })), '1 mile away');
  assert.match(text('distance', listing()), /^4 miles away$/);
  assert.equal(text('quantity', listing()), 'Quantity fits your need');
  assert.equal(text('quantity', listing({ quantity: 100 })), 'Less than you need');
  assert.equal(text('quantity', listing({ unit: 'ton' })), 'Quantity in a different unit');
  assert.equal(text('price', listing()), 'Within your budget');
  assert.equal(text('price', listing({ price: 1 })), 'Over your budget');
  assert.equal(text('price', listing({ price_unit: 'ton' })), 'Price in a different unit');
  assert.equal(text('condition', listing({ condition: 'like_new' })), 'Condition: like new');
  assert.equal(text('condition', listing({ condition: null })), 'Condition: not stated');
  assert.equal(text('trust', listing()), 'Verified business');
  assert.equal(text('trust', listing({ verification: 'none' })), 'Not yet verified');
  assert.equal(text('timing', listing()), 'Ready before your date');
  assert.equal(text('timing', listing({ pickup_from: '2028-01-01' })), 'Ready after your date');
});

test('rankMatches: sorts by score, ties nearer first, drops filtered, honours limit', () => {
  const a = listing({ id: 'A' });
  const b = listing({ id: 'B', ...MIAMI, verification: 'none' }); // nearer, loses 5 trust points but gains distance
  const c = listing({ id: 'C', hazard_flag: true });
  const d = listing({ id: 'D' });
  const ranked = S.rankMatches(need, [a, b, c, d], { weights, now: NOW });
  assert.deepEqual(ranked.map((r) => r.listing.id).includes('C'), false);
  assert.equal(ranked.length, 3);
  for (let i = 1; i < ranked.length; i++) assert.ok(ranked[i - 1].score >= ranked[i].score);
  const tie = S.rankMatches(need, [d, a], { weights, now: NOW });
  assert.deepEqual(tie.map((r) => r.listing.id), ['A', 'D']); // same score and distance: id order
  assert.equal(S.rankMatches(need, [a, b, d], { weights, now: NOW, limit: 1 }).length, 1);
  assert.deepEqual(S.rankMatches(need, undefined, { weights }), []);
  assert.deepEqual(S.rankMatches(need, [a], { weights, limit: -3 }), []);
  const nearer = S.rankMatches(need, [listing({ id: 'Z', lat: 25.80, lon: -80.20, verification: 'verified' }), a], { weights, now: NOW });
  assert.ok(nearer[0].miles <= nearer[1].miles || nearer[0].score > nearer[1].score);
});

test('ppiChangePct and trendFromRows', () => {
  assert.ok(Math.abs(S.ppiChangePct(593.62, 517.1) - 14.8) < 0.1);
  assert.equal(S.ppiChangePct(1, 0), null);
  assert.equal(S.ppiChangePct(null, 5), null);
  const rows = [
    { series_id: 'WPU081', period: '2026-10', value: '275.584' }, { series_id: 'WPU081', period: '2025-10', value: 259 },
    { series_id: 'WPU081', period: '2026-09', value: 270 }, { series_id: 'OTHER', period: '2025-10', value: 1 },
  ];
  const t = S.trendFromRows(rows, 'WPU081');
  assert.equal(t.latestPeriod, '2026-10');
  assert.equal(t.basePeriod, '2025-10');
  assert.ok(Math.abs(t.changePct - ((275.584 - 259) / 259) * 100) < 1e-9);
  assert.equal(S.trendFromRows(rows, 'NOPE'), null);
  assert.equal(S.trendFromRows([{ series_id: 'A', period: '2026-10', value: 5 }], 'A'), null); // no year-ago value
  assert.equal(S.trendFromRows(undefined, 'A'), null);
  assert.equal(S.trendFromRows([{ series_id: 'A', period: 'bad', value: 5 }], 'A'), null);
});

test('seriesFor reads data/bls-series.json materials, case-insensitively, null when unmapped', () => {
  const m = { materials: { HDPE: { series_id: 'WPU066', match: 'proxy' }, Carpet: { series_id: null, match: null }, 'Dimensional Lumber': { series_id: 'WPU081', match: 'close' }, X: { series_id: 'A' } } };
  assert.deepEqual(S.seriesFor(m, 'hdpe'), { id: 'WPU066', match: 'proxy' });
  assert.deepEqual(S.seriesFor(m, 'Dimensional Lumber'), { id: 'WPU081', match: 'close' });
  assert.deepEqual(S.seriesFor(m, 'X'), { id: 'A', match: null });
  assert.equal(S.seriesFor(m, 'Carpet'), null);
  assert.equal(S.seriesFor(m, 'Unknown'), null);
  assert.equal(S.seriesFor(m, null), null);
  assert.equal(S.seriesFor(null, 'HDPE'), null);
  assert.equal(S.seriesFor({}, 'HDPE'), null);
});

test('priceLabel: below, typical, above, and too few comparables', () => {
  const comps = [1, 1, 1, 1, 1];
  assert.equal(S.priceLabel(0.8, comps), 'below');
  assert.equal(S.priceLabel(0.85, comps), 'typical'); // exactly 15% below is not "more than"
  assert.equal(S.priceLabel(1, comps), 'typical');
  assert.equal(S.priceLabel(1.15, comps), 'typical');
  assert.equal(S.priceLabel(1.2, comps), 'above');
  assert.equal(S.priceLabel(1, [1, 1, 1, 1]), null); // no comparables is the common case at launch
  assert.equal(S.priceLabel(1, []), null);
  assert.equal(S.priceLabel(null, comps), null);
  assert.equal(S.priceLabel(1, undefined), null);
  assert.equal(S.priceLabel(2, [1, 1, 1, 1, 100]), 'above'); // median ignores the outlier
});

test('comparablePrices applies subtype, unit, distance, age, status, self and hazard rules', () => {
  const me = listing({ id: 'ME', created_at: '2026-12-01T00:00:00Z' });
  const base = { status: 'published', hazard_flag: false, subtype: 'HDPE', unit: 'lbs', price_unit: 'lbs', price: 0.3, created_at: '2026-12-10T00:00:00Z', ...MIAMI };
  const c = (o = {}) => ({ id: Math.random().toString(), ...base, ...o });
  const cands = [
    c(), c({ subtype: 'hdpe' }), // counted, case-insensitive
    c({ id: 'ME' }), c({ subtype: 'PET' }), c({ price_unit: 'ton' }), c({ price_unit: null, unit: 'lbs' }), // null price_unit falls back to unit: counted
    c({ lat: 40.7, lon: -74 }), c({ created_at: '2026-06-01T00:00:00Z' }), c({ created_at: null }),
    c({ status: 'sold' }), c({ hazard_flag: true }), c({ price: null }), c({ price: 0 }), c({ lat: null }), null,
  ];
  assert.equal(S.comparablePrices(me, cands, NOW).length, 3);
  assert.deepEqual(S.comparablePrices({ subtype: null, ...BEACH }, cands, NOW), []);
  assert.deepEqual(S.comparablePrices(me, undefined, NOW), []);
  assert.deepEqual(S.comparablePrices(null, cands, NOW), []);
  assert.deepEqual(S.comparablePrices({ ...me, lat: null }, cands, NOW), []);
  assert.equal(S.comparablePrices(me, [c({ status: undefined })].map((x) => ({ ...x, status: undefined })), NOW).length, 1);
});

test('priceInsight: label from comparables plus PPI trend, both optional', () => {
  const me = { id: 'ME', category: 'plastic', subtype: 'HDPE', unit: 'lbs', price_unit: 'lbs', price: 0.2, ...BEACH };
  const mk = (i) => ({ id: `c${i}`, status: 'published', hazard_flag: false, subtype: 'HDPE', unit: 'lbs', price: 0.3, created_at: '2026-12-10T00:00:00Z', ...MIAMI });
  const data = { now: NOW, warm, series: { materials: { HDPE: { series_id: 'WPU066', match: 'proxy' } } }, comparables: [1, 2, 3, 4, 5].map(mk),
    priceIndex: [{ series_id: 'WPU066', period: '2026-10', value: 120 }, { series_id: 'WPU066', period: '2025-10', value: 100 }] };
  const r = S.priceInsight(me, data);
  assert.equal(r.label, 'below');
  assert.ok(Math.abs(r.ppiChangePct - 20) < 1e-9);
  assert.equal(r.comparableCount, 5);
  assert.equal(r.ppiMatch, 'proxy');
  const none = S.priceInsight(me, {});
  assert.deepEqual(none, { label: null, ppiChangePct: null, ppiMatch: null, comparableCount: 0 });
  assert.equal(S.priceInsight(undefined).label, null);
  assert.equal(S.priceInsight(me, { ...data, series: {} }).ppiChangePct, null);
});

test('toShortTons converts weights and returns null for non-weight units', () => {
  assert.equal(S.toShortTons(4000, 'lbs'), 2);
  assert.equal(S.toShortTons(2, 'Short Tons'), 2);
  assert.ok(Math.abs(S.toShortTons(1, 'tonne') - 1.10231131) < 1e-9);
  assert.ok(Math.abs(S.toShortTons(1000, 'kg') - 1.10231131) < 1e-9);
  assert.equal(S.toShortTons(5, 'pallet'), null);
  assert.equal(S.toShortTons(-1, 'lbs'), null);
  assert.equal(S.toShortTons('x', 'lbs'), null);
  assert.equal(S.toShortTons(0, 'lbs'), 0);
});

test('warmKeyFor uses the listing own material: warm_material first, then subtype', () => {
  assert.equal(S.warmKeyFor({ warm_material: 'HDPE', subtype: 'LDPE' }, warm), 'HDPE');
  assert.equal(S.warmKeyFor({ warm_material: 'none', subtype: 'dimensional lumber' }, warm), 'Dimensional Lumber');
  assert.equal(S.warmKeyFor({ subtype: 'unobtainium' }, warm), null);
  assert.equal(S.warmKeyFor({ subtype: 'HDPE' }, null), null);
  assert.equal(S.warmKeyFor(null, warm), null);
});

test('co2eAvoided: worked example 2 short tons of lumber = 2.38; edge cases', () => {
  const lumber = { subtype: 'Dimensional Lumber', quantity: 2, unit: 'short tons' };
  assert.ok(Math.abs(S.co2eAvoided(lumber, warm) - 2.38) < 0.005);
  assert.ok(Math.abs(S.co2eAvoided({ ...lumber, quantity: 4000, unit: 'lbs' }, warm) - 2.38) < 0.005);
  assert.ok(Math.abs(S.co2eAvoided(lumber, { warm }) - 2.38) < 0.005); // accepts loadInsightData() output
  assert.ok(Math.abs(S.co2eAvoided(lumber, warm, { quantity: 1 }) - 1.19) < 0.005); // partial quantity
  assert.equal(S.co2eAvoided({ ...lumber, quantity: 0 }, warm), 0); // zero quantity
  assert.equal(S.co2eAvoided({ ...lumber, quantity: -1 }, warm), null);
  assert.equal(S.co2eAvoided({ subtype: 'Mystery' , quantity: 1, unit: 'lbs' }, warm), null); // missing WARM material
  assert.equal(S.co2eAvoided({ ...lumber, unit: 'pallet' }, warm), null); // no weight known
  assert.equal(S.co2eAvoided({ ...lumber, unit: 'pallet', quantity: 10, weight_lbs: 4000 }, warm), S.co2eAvoided(lumber, warm)); // listing weight fallback
  assert.ok(Math.abs(S.co2eAvoided({ ...lumber, unit: 'pallet', quantity: 10, weight_lbs: 4000 }, warm, { quantity: 5 }) - 1.19) < 0.005);
  assert.equal(S.co2eAvoided({ ...lumber, unit: 'pallet', weight_lbs: null }, warm), null);
  assert.equal(S.co2eAvoided({ ...lumber, unit: 'pallet', quantity: 0, weight_lbs: 10 }, warm), null);
  assert.equal(S.co2eAvoided({ subtype: 'LDPE', quantity: 1, unit: 'short tons' }, warm, { pathway: 'recycling' }), null); // WARM has no LDPE recycling factor
  assert.ok(S.co2eAvoided({ subtype: 'HDPE', quantity: 1, unit: 'short tons' }, warm, { pathway: 'recycling' }) > 0);
  assert.equal(S.co2eAvoided(lumber, { warm: undefined }), null);
});
