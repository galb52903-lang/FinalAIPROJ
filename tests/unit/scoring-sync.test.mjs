// The server and browser copies of the scoring math must stay identical (docs/architecture-plan.md section 1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const START = '// ---- shared:start';
const END = '// ---- shared:end ----';
function block(src) {
  const a = src.indexOf(START), b = src.indexOf(END);
  assert.ok(a >= 0 && b > a, 'shared markers missing');
  assert.equal(src.indexOf(START, a + 1), -1, 'only one shared block allowed');
  return src.slice(a, b + END.length);
}

test('netlify/functions/_lib/scoring.mjs and public/js/lib/insight.js share an identical block', () => {
  assert.equal(block(read('public/js/lib/insight.js')), block(read('netlify/functions/_lib/scoring.mjs')));
});

test('the shared block does no I/O and hard-codes no weights', () => {
  const b = block(read('netlify/functions/_lib/scoring.mjs'));
  assert.doesNotMatch(b, /\b(fetch|readFile|process\.env|import\()/);
  assert.doesNotMatch(b, /material:\s*30|distance:\s*20/);
});

test('the browser copy exports what the plan promises', async () => {
  const m = await import('../../public/js/lib/insight.js');
  for (const name of ['haversineMiles', 'boundingBox', 'loadInsightData', 'priceInsight', 'co2eAvoided']) assert.equal(typeof m[name], 'function', name);
});

test('loadInsightData reads the two data files and price_index with injected deps', async () => {
  const { loadInsightData } = await import('../../public/js/lib/insight.js');
  const files = { '/data/warm-v16.json': { version: 'WARM v16', factors: { HDPE: {} } }, '/data/bls-series.json': { series: { plastic: 'X' } } };
  const fetchImpl = async (url) => (files[url] ? { ok: true, json: async () => files[url] } : { ok: false, status: 404 });
  const rows = [{ series_id: 'X', period: '2026-10', value: 1 }, { series_id: 'X', period: '2026-09', value: 1 }];
  const client = { from: () => ({ select: () => ({ order: () => ({ limit: async () => ({ data: rows, error: null }) }) }) }) };
  const d = await loadInsightData({ client, fetchImpl });
  assert.deepEqual(d.warm, { HDPE: {} });
  assert.equal(d.asOf, '2026-10');
  assert.deepEqual(d.comparables, []);
  const failing = { from: () => { throw new Error('offline'); } };
  assert.deepEqual((await loadInsightData({ client: failing, fetchImpl })).priceIndex, []);
  const errClient = { from: () => ({ select: () => ({ order: () => ({ limit: async () => ({ data: null, error: { code: 'x' } }) }) }) }) };
  assert.deepEqual((await loadInsightData({ client: errClient, fetchImpl })).priceIndex, []);
  await assert.rejects(loadInsightData({ client, fetchImpl: async () => ({ ok: false, status: 500 }) }), /Could not load/);
});
