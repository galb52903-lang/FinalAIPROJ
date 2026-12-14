import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeQuery, searchPlace, OpenMeteoError, OPEN_METEO_URL } from '../../netlify/functions/_lib/open-meteo.mjs';

// Real responses, recorded 2026-12-14 (tests/fixtures/open-meteo/). Never call the live API from a test.
const fixture = (name) => readFile(new URL(`../fixtures/open-meteo/${name}`, import.meta.url), 'utf8');
const jsonResponse = (text, status = 200) => new Response(text, { status, headers: { 'content-type': 'application/json' } });

test('normalizeQuery lower-cases, trims and collapses spaces', () => {
  assert.equal(normalizeQuery('  Fort   Lauderdale '), 'fort lauderdale');
  assert.equal(normalizeQuery('33127'), '33127');
  assert.equal(normalizeQuery(42), '');
  assert.equal(normalizeQuery(undefined), '');
});

test('searchPlace reads the recorded ZIP 33127 answer', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url: new URL(url), init };
    return jsonResponse(await fixture('search-33127.2026-12-14.json'));
  };
  const place = await searchPlace('33127', { fetchImpl });
  assert.deepEqual(place, {
    lat: 25.77427,
    lon: -80.19366,
    label: 'Miami, Florida',
    county: 'Miami-Dade County',
    timezone: 'America/New_York',
  });
  assert.equal(seen.url.origin + seen.url.pathname, OPEN_METEO_URL);
  assert.equal(seen.url.searchParams.get('name'), '33127');
  assert.equal(seen.url.searchParams.get('countryCode'), 'US');
  assert.equal(seen.url.searchParams.get('count'), '1');
  assert.ok(seen.init.signal, 'request has a timeout signal');
});

test('no match (no results key) returns null, not an error', async () => {
  const fetchImpl = async () => jsonResponse(await fixture('search-no-match.2026-12-14.json'));
  assert.equal(await searchPlace('zzzz-no-such-place', { fetchImpl }), null);
});

test('HTTP 429 maps to rate_limited', async () => {
  const fetchImpl = async () => new Response('', { status: 429 });
  await assert.rejects(searchPlace('33127', { fetchImpl }), (e) => e instanceof OpenMeteoError && e.code === 'rate_limited');
});

test('other HTTP errors map to upstream_error without the URL', async () => {
  const fetchImpl = async () => new Response('', { status: 500 });
  await assert.rejects(searchPlace('33127', { fetchImpl }), (e) => e.code === 'upstream_error' && !/geocoding-api/.test(e.message));
});

test('a timeout or network failure maps to upstream_error', async () => {
  const fetchImpl = async () => {
    throw new Error('socket hang up');
  };
  await assert.rejects(searchPlace('33127', { fetchImpl }), (e) => e.code === 'upstream_error');
});

test('an unreadable body maps to upstream_error', async () => {
  const fetchImpl = async () => new Response('<html>', { status: 200 });
  await assert.rejects(searchPlace('33127', { fetchImpl }), (e) => e.code === 'upstream_error');
});

test('a hit without coordinates is refused', async () => {
  const fetchImpl = async () => jsonResponse(JSON.stringify({ results: [{ name: 'Nowhere' }] }));
  await assert.rejects(searchPlace('nowhere', { fetchImpl }), (e) => e.code === 'upstream_error');
});
