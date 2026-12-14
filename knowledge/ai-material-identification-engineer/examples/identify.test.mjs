// Run: node --test knowledge/ai-material-identification-engineer/examples/identify.test.mjs
// Claude is mocked here: tests never call the real API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, validateResponse, estimateCostUsd, LISTING_SCHEMA } from './identify.mjs';

const WARM = ['Dimensional Lumber', 'HDPE', 'Structural Steel'];
const reply = (obj, stop_reason = 'end_turn') => ({ stop_reason, content: [{ type: 'text', text: JSON.stringify(obj) }] });
const good = {
  category: 'wood', subtype: 'dimensional lumber', title: '2x4 offcuts, about 3 pallets',
  description: 'Kiln-dried 2x4 offcuts, lengths 2 to 6 ft (estimated).', condition: 'used_good',
  estimated_quantity: 3, quantity_unit: 'pallets', estimated_weight_lbs: 1800, hazard_flag: false,
  hazard_reason: '', warm_material: 'Dimensional Lumber', confidence: 0.82, questions: [],
};

test('request uses structured output, a cached system prompt and url images', () => {
  const r = buildRequest({ systemPrompt: 'x'.repeat(3000), photoUrls: ['https://example.supabase.co/signed/1.jpg'], note: '' });
  assert.equal(r.output_config.format.type, 'json_schema');
  assert.equal(r.output_config.format.schema.additionalProperties, false);
  assert.deepEqual(r.system[0].cache_control, { type: 'ephemeral' });
  assert.equal(r.messages[0].content[0].source.type, 'url');
  assert.equal(LISTING_SCHEMA.required.length, Object.keys(LISTING_SCHEMA.properties).length);
});

test('a valid answer becomes a draft', () => {
  const v = validateResponse(reply(good), WARM);
  assert.equal(v.ok, true);
  assert.equal(v.status, 'draft');
  assert.equal(v.lowConfidence, false);
});

test('a hazard goes to pending_review (decision 0004)', () => {
  const v = validateResponse(reply({ ...good, hazard_flag: true, hazard_reason: 'Painted wood, unknown paint' }), WARM);
  assert.equal(v.status, 'pending_review');
});

test('range and lookup rules the schema cannot enforce', () => {
  assert.deepEqual(validateResponse(reply({ ...good, confidence: 1.4 }), WARM).errors, ['confidence must be 0..1']);
  assert.deepEqual(validateResponse(reply({ ...good, hazard_flag: true }), WARM).errors, ['hazard_flag needs hazard_reason']);
  assert.match(validateResponse(reply({ ...good, warm_material: 'Oak' }), WARM).errors[0], /unknown WARM/);
});

test('max_tokens cut-off is a failure', () => {
  assert.equal(validateResponse(reply(good, 'max_tokens'), WARM).ok, false);
});

test('cost of one 1568x1176 photo on Sonnet 5.5 is about one cent', () => {
  const usd = estimateCostUsd({ width: 1568, height: 1176 });
  assert.ok(usd > 0.007 && usd < 0.012, `got ${usd}`);
});
