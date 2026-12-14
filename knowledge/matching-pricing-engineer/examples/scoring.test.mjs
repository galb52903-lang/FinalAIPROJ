// Run: node --test knowledge/matching-pricing-engineer/examples/scoring.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { haversineMiles, matchScore, ppiChangePct, priceLabel, co2eAvoided, WEIGHTS } from './scoring.mjs';

// Coordinates from the Open-Meteo Geocoding API (fetched 2026-12-14).
const MIAMI = { lat: 25.77427, lon: -80.19366 };
const MIAMI_BEACH = { lat: 25.79065, lon: -80.13005 };

const need = {
  category: 'plastic', subtype: 'HDPE', qty_min: 500, qty_max: 2000, unit: 'lbs',
  budget: 400, max_distance_mi: 25, conditions: ['new', 'like_new', 'used_good', 'used_fair'],
  wanted_by: '2027-01-15', ...MIAMI,
};
const listing = {
  category: 'plastic', subtype: 'HDPE', status: 'published', hazard_flag: false,
  quantity: 1200, unit: 'lbs', price: 0.25, condition: 'used_good', verification: 'verified',
  pickup_from: '2027-01-02', expires_at: '2027-02-01', ...MIAMI_BEACH,
};
const now = new Date('2026-12-14');

test('haversine: Miami to Miami Beach is about 4.1 miles', () => {
  assert.equal(haversineMiles(MIAMI.lat, MIAMI.lon, MIAMI_BEACH.lat, MIAMI_BEACH.lon).toFixed(2), '4.12');
});

test('match score and reasons for a good HDPE match', () => {
  const r = matchScore(need, listing, now);
  // material 30 + distance 20*(1-4.12/25)=16.7 + qty 15 + price 15 ($300 <= $400) + condition 7 + trust 5 + timing 5
  assert.equal(r.score, 94);
  assert.deepEqual(r.reasons, ['Same material (HDPE)', '4 miles away', 'Quantity fits your need']);
});

test('hard filters remove hazardous, unpublished, too far and wrong category', () => {
  assert.equal(matchScore(need, { ...listing, hazard_flag: true }, now), null);
  assert.equal(matchScore(need, { ...listing, status: 'pending_review' }, now), null);
  assert.equal(matchScore({ ...need, max_distance_mi: 2 }, listing, now), null);
  assert.equal(matchScore(need, { ...listing, category: 'metal' }, now), null);
});

test('price insight labels', () => {
  assert.equal(priceLabel(0.25, [0.3, 0.31, 0.29, 0.33, 0.35]), 'Below typical');
  assert.equal(priceLabel(0.31, [0.3, 0.31, 0.29, 0.33, 0.35]), 'Typical');
  assert.equal(priceLabel(0.31, [0.3, 0.31]), 'Not enough listings yet to compare');
  assert.equal(ppiChangePct(593.62, 550).toFixed(1), '7.9');
});

test('CO2e: 2 short tons of dimensional lumber reused avoids about 2.38 MTCO2E', () => {
  assert.equal(co2eAvoided('Dimensional Lumber', 2).toFixed(2), '2.38');
  assert.equal(co2eAvoided('Concrete', 2), null);
});

test('example weights match data/match-weights.json and add up to 100', () => {
  const file = JSON.parse(readFileSync(new URL('../../../data/match-weights.json', import.meta.url), 'utf8'));
  assert.deepEqual(file.weights, WEIGHTS);
  assert.equal(Object.values(file.weights).reduce((a, b) => a + b, 0), 100);
});
