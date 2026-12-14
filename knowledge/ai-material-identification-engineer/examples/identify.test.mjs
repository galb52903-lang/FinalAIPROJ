// Run: node --test knowledge/ai-material-identification-engineer/examples/identify.test.mjs
// Claude is mocked here: tests never call the real API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildRequest, validateResponse, estimateCostUsd, LISTING_SCHEMA, WARM_MATERIALS, MAX_TOKENS } from './identify.mjs';

const WARM = ['Dimensional Lumber', 'HDPE', 'Structural Steel'];
const reply = (obj, stop_reason = 'end_turn') => ({ stop_reason, content: [{ type: 'text', text: JSON.stringify(obj) }] });
const good = {
  category: 'wood', subtype: 'dimensional lumber', title: '2x4 offcuts, about 3 pallets',
  description: 'Kiln-dried 2x4 offcuts, lengths 2 to 6 ft (estimated).', condition: 'used_good',
  estimated_quantity: 3, quantity_unit: 'pallets', estimated_weight_lbs: 1800, hazard_flag: false,
  hazard_reason: '', warm_material: 'Dimensional Lumber', confidence: 0.82, questions: [], uncertain_fields: ['estimated_weight_lbs'],
};

test('request uses structured output, a cached system prompt and url images', () => {
  const r = buildRequest({ systemPrompt: 'x'.repeat(3000), photoUrls: ['https://example.supabase.co/signed/1.jpg'], note: '' });
  assert.equal(r.output_config.format.type, 'json_schema');
  assert.equal(r.output_config.format.schema.additionalProperties, false);
  assert.deepEqual(r.system[0].cache_control, { type: 'ephemeral' });
  assert.equal(r.messages[0].content[0].source.type, 'url');
  assert.equal(LISTING_SCHEMA.required.length, Object.keys(LISTING_SCHEMA.properties).length);
});

test('request leaves room for thinking and sets effort explicitly', () => {
  const r = buildRequest({ systemPrompt: 'x', photoUrls: ['https://example.supabase.co/signed/1.jpg'], note: '' });
  assert.equal(r.max_tokens, 4000);
  assert.equal(MAX_TOKENS, 4000);
  assert.equal(r.output_config.effort, 'medium');
  assert.equal(r.thinking, undefined, 'thinking cannot be disabled with {type:"disabled"} (400); do not send it');
});

test('schema: warm_material is an enum of the 25 WARM v16 names plus none; uncertain_fields is required', () => {
  const warm = JSON.parse(readFileSync(new URL('../../api-integration-expert/examples/warm-v16.json', import.meta.url), 'utf8'));
  assert.equal(WARM_MATERIALS.length, 25);
  assert.deepEqual([...WARM_MATERIALS].sort(), Object.keys(warm.factors).sort());
  assert.deepEqual(LISTING_SCHEMA.properties.warm_material.enum, [...WARM_MATERIALS, 'none']);
  assert.ok(LISTING_SCHEMA.required.includes('uncertain_fields'));
  assert.equal(LISTING_SCHEMA.properties.uncertain_fields.type, 'array');
  assert.ok(LISTING_SCHEMA.properties.uncertain_fields.items.enum.includes('estimated_weight_lbs'));
  assert.ok(!LISTING_SCHEMA.properties.uncertain_fields.items.enum.includes('hazard_flag'));
});

test('a valid answer becomes a draft', () => {
  const v = validateResponse(reply(good), WARM);
  assert.equal(v.ok, true);
  assert.equal(v.status, 'draft');
  assert.equal(v.lowConfidence, false);
  assert.deepEqual(v.uncertainFields, ['estimated_weight_lbs']);
});

test('"none" is a valid warm_material; a thinking block before the text is skipped', () => {
  const r = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '...' }, { type: 'text', text: JSON.stringify({ ...good, warm_material: 'none' }) }] };
  assert.equal(validateResponse(r).ok, true);
});

test('a hazard goes to pending_review (decision 0004)', () => {
  const v = validateResponse(reply({ ...good, hazard_flag: true, hazard_reason: 'Painted wood, unknown paint' }), WARM);
  assert.equal(v.status, 'pending_review');
});

test('range and lookup rules the schema cannot enforce', () => {
  assert.deepEqual(validateResponse(reply({ ...good, confidence: 1.4 }), WARM).errors, ['confidence must be 0..1']);
  assert.deepEqual(validateResponse(reply({ ...good, hazard_flag: true }), WARM).errors, ['hazard_flag needs hazard_reason']);
  assert.match(validateResponse(reply({ ...good, warm_material: 'Oak' }), WARM).errors[0], /unknown WARM/);
  assert.deepEqual(validateResponse(reply({ ...good, uncertain_fields: ['hazard_flag'] }), WARM).errors, ['uncertain_fields invalid']);
  assert.deepEqual(validateResponse(reply({ ...good, uncertain_fields: ['title', 'title'] }), WARM).errors, ['uncertain_fields invalid']);
});

test('max_tokens cut-off is a typed failure: 503 and "Fill in myself"', () => {
  const v = validateResponse(reply(good, 'max_tokens'), WARM);
  assert.deepEqual([v.ok, v.kind, v.httpStatus, v.fallback], [false, 'max_tokens', 503, 'fill_in_myself']);
});

test('a refusal is checked before parsing: typed failure, not "not JSON"', () => {
  const refusal = { stop_reason: 'refusal', stop_details: { category: 'other' }, content: [{ type: 'text', text: "I can't help with that." }] };
  const v = validateResponse(refusal, WARM);
  assert.deepEqual([v.ok, v.kind, v.httpStatus, v.fallback], [false, 'refusal', 503, 'fill_in_myself']);
  assert.ok(!v.errors.includes('not JSON'));
  assert.equal(validateResponse(refusal).kind, 'refusal');   // and with no content at all
  assert.equal(validateResponse({ stop_reason: 'refusal', content: [] }).kind, 'refusal');
});

test('text that is not JSON is its own typed failure (503)', () => {
  const v = validateResponse({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Sorry' }] }, WARM);
  assert.deepEqual([v.kind, v.httpStatus], ['not_json', 503]);
});

test('cost of one 1568x1176 photo on Sonnet 5.5 is about one cent (cache write is the default)', () => {
  const usd = estimateCostUsd({ width: 1568, height: 1176 });
  assert.ok(usd > 0.010 && usd < 0.012, `got ${usd}`);
});

test('cache write costs 1.25x, not "almost nothing"; a read is cheaper', () => {
  const base = { width: 1568, height: 1176 };
  const write = estimateCostUsd({ ...base, cache: 'write' });
  const read = estimateCostUsd({ ...base, cache: 'read' });
  const none = estimateCostUsd({ ...base, cache: 'none' });
  assert.ok(write > none && none > read);
  assert.ok(Math.abs((write - none) - 1200 * 0.25 * 2 / 1e6) < 1e-9);   // the 25% write surcharge on 1,200 tokens at $2/M
  assert.throws(() => estimateCostUsd({ ...base, cache: 'maybe' }));
});

test('thinking tokens are extra: 0 by default, billed at the output price when measured', () => {
  const base = { width: 1568, height: 1176 };
  const extra = estimateCostUsd({ ...base, thinkingTokens: 1000 }) - estimateCostUsd(base);
  assert.ok(Math.abs(extra - 0.01) < 1e-9, `1,000 thinking tokens at $10/M add one cent, got ${extra}`);
});
