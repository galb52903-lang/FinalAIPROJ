// Run: node --test knowledge/trust-safety-expert/examples/prescreen.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { prescreen, decideStatus } from './prescreen.mjs';

test('clean materials pass the pre-screen', () => {
  for (const t of ['40 wooden pallets, good condition', 'HDPE offcuts, 1,200 lbs', 'Structural steel I-beams, 20 ft']) {
    assert.equal(prescreen(t).needsReview, false, t);
  }
});

test('risky items go to review with a reason', () => {
  assert.deepEqual(prescreen('4 drums of unknown liquid').reasons, ['Unknown container contents']);
  assert.deepEqual(prescreen('Box of used lithium batteries').reasons, ['Batteries (universal waste)']);
  assert.deepEqual(prescreen('Old 9x9 tile from a 1960s floor').reasons, ['Possible asbestos']);
});

test('status rules: declaration required, any doubt means review', () => {
  assert.equal(decideStatus({ declared: false, aiHazard: false, text: 'pallets' }).status, 'blocked');
  assert.equal(decideStatus({ declared: true, aiHazard: true, text: 'pallets' }).status, 'pending_review');
  assert.equal(decideStatus({ declared: true, aiHazard: false, text: 'aerosol cans, 2 boxes' }).status, 'pending_review');
  assert.equal(decideStatus({ declared: true, aiHazard: false, text: 'cardboard boxes, flat' }).status, 'published');
});

test('whole-word matching: "acrylic" does not trigger "acid"; "oily stains" does trigger review', () => {
  assert.equal(prescreen('Acrylic sheets, protective film still on').needsReview, false);
  assert.deepEqual(prescreen('Used pallets, a few oily stains').reasons, ['Oily or contaminated']);
});
