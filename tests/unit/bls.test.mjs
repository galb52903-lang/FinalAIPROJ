import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fetchPriceSeries, blsEndpoint, BlsError } from '../../netlify/functions/_lib/bls.mjs';

// Real answer, recorded 2026-12-14: the BLS v1 daily quota for this IP was already used up.
const quotaFixture = () => readFile(new URL('../fixtures/bls/timeseries-v1-quota-reached.2026-12-14.json', import.meta.url), 'utf8');
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });

// SYNTHETIC answer in the documented BLS shape (not a recorded response). Values are invented for parsing tests.
const synthetic = {
  status: 'REQUEST_SUCCEEDED',
  responseTime: 12,
  message: ['Series does not exist for Series WPU0661'],
  Results: {
    series: [
      {
        seriesID: 'WPU081',
        data: [
          { year: '2026', period: 'M13', periodName: 'Annual', value: '999.0', footnotes: [{}] },
          { year: '2026', period: 'M10', periodName: 'October', value: '275.584', footnotes: [{ code: 'P', text: 'Preliminary' }] },
          { year: '2026', period: 'M09', periodName: 'September', value: '282.695', footnotes: [{}] },
          { year: '2025', period: 'M10', periodName: 'October', value: '259.0', footnotes: [{}] },
          { year: '2025', period: 'M11', periodName: 'November', value: 'bad', footnotes: [{}] },
        ],
      },
      { seriesID: 'WPU066', data: [{ year: '2026', period: 'M10', periodName: 'October', value: '0', footnotes: [{}] }] },
    ],
  },
};

const call = (fetchImpl, extra = {}) =>
  fetchPriceSeries({ seriesIds: ['WPU081', 'WPU066', 'WPU0661'], startYear: 2025, endYear: 2026, fetchImpl, ...extra });

test('endpoint is v1 without a key and v2 with one', () => {
  assert.equal(blsEndpoint(undefined), 'https://api.bls.gov/publicAPI/v1/timeseries/data/');
  assert.equal(blsEndpoint('k'), 'https://api.bls.gov/publicAPI/v2/timeseries/data/');
});

test('request body is JSON with series, years, and the key only when given', async () => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push({ url, init, body: JSON.parse(init.body) });
    return json(synthetic);
  };
  await call(fetchImpl);
  await call(fetchImpl, { key: 'secret-key-value' });
  assert.equal(sent[0].url, 'https://api.bls.gov/publicAPI/v1/timeseries/data/');
  assert.deepEqual(sent[0].body, { seriesid: ['WPU081', 'WPU066', 'WPU0661'], startyear: '2025', endyear: '2026' });
  assert.equal(sent[0].init.headers['content-type'], 'application/json');
  assert.ok(sent[0].init.signal);
  assert.equal(sent[1].url, 'https://api.bls.gov/publicAPI/v2/timeseries/data/');
  assert.equal(sent[1].body.registrationkey, 'secret-key-value');
});

test('parses monthly rows, drops M13 and non-numeric or zero values, keys periods as YYYY-MM', async () => {
  const out = await call(async () => json(synthetic));
  assert.deepEqual(out.rows, [
    { series_id: 'WPU081', period: '2026-10', value: 275.584 },
    { series_id: 'WPU081', period: '2026-09', value: 282.695 },
    { series_id: 'WPU081', period: '2025-10', value: 259 },
  ]);
  assert.equal(out.seriesCount, 1);
  assert.deepEqual(out.missing, ['WPU066', 'WPU0661']);
  assert.deepEqual(out.warnings, ['Series does not exist for Series WPU0661']);
  assert.equal(out.version, 'v1');
});

test('the recorded quota answer (REQUEST_NOT_PROCESSED) is a rate_limited error', async () => {
  const fixture = await quotaFixture();
  await assert.rejects(call(async () => new Response(fixture, { status: 200 })), (e) => e instanceof BlsError && e.code === 'rate_limited');
});

test('HTTP 429 is rate_limited; other HTTP errors are upstream_error', async () => {
  await assert.rejects(call(async () => new Response('', { status: 429 })), (e) => e.code === 'rate_limited');
  await assert.rejects(call(async () => new Response('', { status: 503 })), (e) => e.code === 'upstream_error');
});

test('a timeout or network failure is upstream_error', async () => {
  await assert.rejects(
    call(async () => {
      throw new Error('aborted');
    }),
    (e) => e.code === 'upstream_error',
  );
});

test('REQUEST_NOT_PROCESSED without the quota text is upstream_error', async () => {
  await assert.rejects(call(async () => json({ status: 'REQUEST_NOT_PROCESSED', message: ['Something else'] })), (e) => e.code === 'upstream_error');
});

test('an unreadable body is upstream_error', async () => {
  await assert.rejects(call(async () => new Response('<html>', { status: 200 })), (e) => e.code === 'upstream_error');
});

test('error messages never contain the key', async () => {
  await assert.rejects(
    call(async () => json({ status: 'REQUEST_NOT_PROCESSED', message: ['x'] }), { key: 'LEAK-ME' }),
    (e) => !String(e.message).includes('LEAK-ME'),
  );
});

test('the version is v2 when a key is given', async () => {
  const out = await call(async () => json(synthetic), { key: 'k' });
  assert.equal(out.version, 'v2');
});
