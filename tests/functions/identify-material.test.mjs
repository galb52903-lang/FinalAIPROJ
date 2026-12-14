// identify-material with the guard, Supabase and Claude all faked. No network, no API key.
import test from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { makeHandler, sniffImage, checkInput, pathsAllowed, identifyLimit } from '../../netlify/functions/identify-material.mjs';

const BIZ = '11111111-1111-4111-8111-111111111111';
const OTHER_BIZ = '22222222-2222-4222-8222-222222222222';
const LISTING = '33333333-3333-4333-8333-333333333333';
const PHOTO = '44444444-4444-4444-8444-444444444444';
const PATH = `${BIZ}/${LISTING}/${PHOTO}.jpg`;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const NOW = Date.parse('2026-12-14T18:00:00Z');

const GOOD = {
  category: 'wood', subtype: 'dimensional lumber', title: '2x4 offcuts, about 3 pallets',
  description: 'Kiln-dried 2x4 offcuts (estimated).', condition: 'used_good', estimated_quantity: 3,
  quantity_unit: 'pallets', estimated_weight_lbs: 1800, hazard_flag: false, hazard_reason: '',
  warm_material: 'Dimensional Lumber', confidence: 0.82, questions: [], uncertain_fields: ['estimated_weight_lbs'],
};
const claudeReply = (obj, stop_reason = 'end_turn') => ({
  stop_reason, content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(obj) }],
  usage: { input_tokens: 2652, cache_creation_input_tokens: 1200, cache_read_input_tokens: 0, output_tokens: 900, output_tokens_details: { thinking_tokens: 600 } },
});

// Minimal supabase-js fake: from().select().eq().maybeSingle(), storage.from().download(), rpc().
function fakeDb(o = {}) {
  const calls = { rpc: [], downloads: [] };
  const tables = {
    profiles: o.profile === undefined ? { data: { business_id: BIZ, businesses: { verification: 'email' } }, error: null } : o.profile,
    listings: o.listing === undefined ? { data: { id: LISTING, business_id: BIZ }, error: null } : o.listing,
  };
  const db = {
    calls,
    from(table) {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => tables[table] };
      return q;
    },
    storage: {
      from: (bucket) => ({
        download: async (path) => {
          calls.downloads.push({ bucket, path });
          if (o.download) return o.download(path);
          return { data: new Blob([JPEG]), error: null };
        },
      }),
    },
    async rpc(name, args) {
      calls.rpc.push({ name, args });
      if (name === 'bump_ai_usage') return o.bump ?? { data: 1, error: null };
      if (name === 'flag_listing_hazard') return o.flag ?? { data: null, error: null };
      return { data: null, error: { code: '42883' } };
    },
  };
  return db;
}

function setup(o = {}) {
  const db = fakeDb(o);
  const logs = [];
  const sent = [];
  const guardCalls = [];
  const handler = makeHandler({
    guard: async (req, opts) => {
      guardCalls.push(opts);
      if (o.guardError) return { error: new Response('{"error":"unauthenticated"}', { status: 401 }) };
      return { user: { id: 'u1', role: 'user' }, supabase: db };
    },
    createAnthropic: () => ({
      messages: {
        create: async (params) => {
          sent.push(params);
          if (o.claudeThrows) throw o.claudeThrows;
          return o.claude ?? claudeReply(GOOD);
        },
      },
    }),
    env: { ANTHROPIC_API_KEY: 'test-not-a-key', ...(o.env || {}) },
    now: () => NOW,
    log: (x) => logs.push(x),
  });
  return { handler, db, logs, sent, guardCalls };
}

const req = (body, method = 'POST') => new Request('https://x.test/api/identify-material', {
  method, headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
  body: method === 'POST' ? JSON.stringify(body) : undefined,
});
const okBody = { listing_id: LISTING, photo_paths: [PATH], note: 'Three pallets' };

test('200: validated draft, no hazard_reason or confidence, usage logged with cost', async () => {
  const { handler, db, logs, sent } = setup();
  const r = await handler(req(okBody));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const body = await r.json();
  assert.deepEqual(Object.keys(body).sort(), ['draft', 'lowConfidence', 'status']);
  assert.equal(body.status, 'draft');
  assert.equal(body.lowConfidence, false);
  assert.ok(!('hazard_reason' in body.draft) && !('confidence' in body.draft));
  // Claude got one base64 JPEG read from the bucket, sniffed as JPEG.
  assert.equal(sent.length, 1);
  assert.equal(sent[0].messages[0].content[0].source.media_type, 'image/jpeg');
  assert.deepEqual(db.calls.downloads, [{ bucket: 'listing-photos', path: PATH }]);
  assert.deepEqual(db.calls.rpc.map((c) => c.name), ['bump_ai_usage']);
  assert.deepEqual(db.calls.rpc[0].args, { p_kind: 'identify' });
  const line = logs.find((l) => l.event === 'claude_call');
  assert.equal(line.outcome, 'ok');
  assert.equal(line.thinking_tokens, 600);
  assert.equal(line.cost_usd, 0.017304); // 2652*2 + 1200*2.5 + 900*10
  assert.ok(!JSON.stringify(logs).includes(PATH) && !JSON.stringify(logs).includes('u1'));
});

test('guard runs first and its error is returned as is', async () => {
  const { handler, sent, guardCalls } = setup({ guardError: true });
  const r = await handler(req(okBody));
  assert.equal(r.status, 401);
  assert.deepEqual(guardCalls, [{ role: 'user' }]);
  assert.equal(sent.length, 0);
});

test('405 for GET', async () => {
  const { handler } = setup();
  assert.equal((await handler(req(null, 'GET'))).status, 405);
});

test('400 for bad input, and the daily counter is not charged', async () => {
  for (const body of [
    {}, { listing_id: 'x', photo_paths: [PATH] }, { listing_id: LISTING, photo_paths: [] },
    { listing_id: LISTING, photo_paths: [PATH, PATH] }, { listing_id: LISTING, photo_paths: [PATH], note: 'n'.repeat(501) },
    { listing_id: LISTING, photo_paths: [PATH], extra: 1 }, { listing_id: LISTING, photo_paths: Array(4).fill(PATH) },
  ]) {
    const { handler, db } = setup();
    const r = await handler(req(body));
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
    assert.equal(db.calls.rpc.length, 0);
  }
});

test('403 when a path is outside <my business>/<listing>/ (other business, other listing, traversal)', async () => {
  for (const p of [`${OTHER_BIZ}/${LISTING}/${PHOTO}.jpg`, `${BIZ}/${OTHER_BIZ}/${PHOTO}.jpg`,
    `${BIZ}/${LISTING}/../x/${PHOTO}.jpg`, `${BIZ}/${LISTING}/${PHOTO}.svg`, `${BIZ}/${LISTING}/sub/${PHOTO}.jpg`]) {
    const { handler, db } = setup();
    const r = await handler(req({ listing_id: LISTING, photo_paths: [p] }));
    assert.equal(r.status, 403, p);
    assert.equal(db.calls.downloads.length, 0);
  }
});

test('403 without a business, and when the listing is not ours or not visible', async () => {
  assert.equal((await setup({ profile: { data: { business_id: null }, error: null } }).handler(req(okBody))).status, 403);
  assert.equal((await setup({ listing: { data: null, error: null } }).handler(req(okBody))).status, 403);
  assert.equal((await setup({ listing: { data: { id: LISTING, business_id: OTHER_BIZ }, error: null } }).handler(req(okBody))).status, 403);
});

test('photo checks: missing -> 404, not an image -> 400, too big -> 400; none charge the counter', async () => {
  const cases = [
    [() => ({ data: null, error: { message: 'Object not found' } }), 404],
    [() => ({ data: new Blob(['<svg/>']), error: null }), 400],
    [() => ({ data: new Blob([new Uint8Array(5 * 1024 * 1024 + 1)]), error: null }), 400],
  ];
  for (const [download, status] of cases) {
    const { handler, db, sent } = setup({ download });
    assert.equal((await handler(req(okBody))).status, status);
    assert.equal(db.calls.rpc.length, 0);
    assert.equal(sent.length, 0);
  }
});

test('daily limit: 11th call is 429 with resets_at; verified businesses get 30', async () => {
  const over = setup({ bump: { data: 11, error: null } });
  const r = await over.handler(req(okBody));
  assert.equal(r.status, 429);
  const b = await r.json();
  assert.equal(b.error, 'rate_limited');
  assert.equal(b.resets_at, '2026-12-15T00:00:00.000Z');
  assert.equal(r.headers.get('retry-after'), String(6 * 3600));
  assert.equal(over.sent.length, 0, 'Claude is not called over the limit');

  const verified = setup({ bump: { data: 11, error: null }, profile: { data: { business_id: BIZ, businesses: { verification: 'verified' } }, error: null } });
  assert.equal((await verified.handler(req(okBody))).status, 200);
  assert.equal(identifyLimit('verified'), 30);
  assert.equal(identifyLimit('email'), 10);
});

test('usage RPC errors map through pgError (sign-in required -> 401)', async () => {
  const { handler } = setup({ bump: { data: null, error: { code: '28000', message: 'sign in required' } } });
  assert.equal((await handler(req(okBody))).status, 401);
});

test('no ANTHROPIC_API_KEY -> 503 before the counter is charged', async () => {
  const { handler, db } = setup({ env: { ANTHROPIC_API_KEY: '' } });
  const r = await handler(req(okBody));
  assert.equal(r.status, 503);
  assert.equal((await r.json()).error, 'ai_unavailable');
  assert.equal(db.calls.rpc.length, 0);
});

test('hazard: flag_listing_hazard called with the reason before 200; reason never returned', async () => {
  const reason = 'Blue drums with no label, contents unknown';
  const { handler, db } = setup({ claude: claudeReply({ ...GOOD, category: 'other', hazard_flag: true, hazard_reason: reason }) });
  const r = await handler(req(okBody));
  assert.equal(r.status, 200);
  const text = await r.text();
  assert.ok(!text.includes(reason) && !text.includes('hazard_reason'));
  const body = JSON.parse(text);
  assert.equal(body.status, 'pending_review');
  assert.equal(body.draft.hazard_flag, true);
  assert.deepEqual(db.calls.rpc[1], { name: 'flag_listing_hazard', args: { p_listing_id: LISTING, p_reason: reason } });
});

test('hazard RPC failure fails closed: 42501 -> 403, other -> 500, never a 200', async () => {
  const hazard = claudeReply({ ...GOOD, hazard_flag: true, hazard_reason: 'Possible asbestos lagging' });
  const denied = await setup({ claude: hazard, flag: { data: null, error: { code: '42501', message: 'x' } } }).handler(req(okBody));
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error, 'forbidden');
  const broken = await setup({ claude: hazard, flag: { data: null, error: { code: 'XX000', message: 'x' } } }).handler(req(okBody));
  assert.equal(broken.status, 500);
});

test('low confidence is passed through', async () => {
  const { handler } = setup({ claude: claudeReply({ ...GOOD, confidence: 0.3, questions: ['How many pallets are there?'] }) });
  const b = await (await handler(req(okBody))).json();
  assert.equal(b.lowConfidence, true);
  assert.deepEqual(b.draft.questions, ['How many pallets are there?']);
});

test('refusal, max_tokens, not JSON and invalid values -> 503 ai_unavailable, logged by kind', async () => {
  const cases = [
    [{ stop_reason: 'refusal', stop_details: { category: 'general_harms' }, content: [], usage: { input_tokens: 10, output_tokens: 0 } }, 'refusal'],
    [claudeReply(GOOD, 'max_tokens'), 'max_tokens'],
    [{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Sorry' }], usage: {} }, 'not_json'],
    [claudeReply({ ...GOOD, confidence: 7 }), 'invalid'],
  ];
  for (const [claude, kind] of cases) {
    const { handler, logs, db } = setup({ claude });
    const r = await handler(req(okBody));
    assert.equal(r.status, 503, kind);
    assert.equal((await r.json()).error, 'ai_unavailable');
    assert.equal(logs.at(-1).outcome, kind);
    assert.ok(!db.calls.rpc.some((c) => c.name === 'flag_listing_hazard'));
  }
});

test('Claude 429, spend cap, 529 overloaded, 5xx and connection errors -> 503, cause logged', async () => {
  const gen = (status, type, details) => Anthropic.APIError.generate(status, { type: 'error', error: { type, message: 'm', ...(details ? { details } : {}) } }, undefined, new Headers());
  const cases = [
    [gen(429, 'rate_limit_error'), 'error_rate_limited'],
    [gen(429, 'rate_limit_error', { error_code: 'enforced_spend_limit_reached' }), 'error_spend_limit'],
    [gen(529, 'overloaded_error'), 'error_server'],
    [gen(500, 'api_error'), 'error_server'],
    [gen(401, 'authentication_error'), 'error_auth'],
    [new Anthropic.APIConnectionTimeoutError(), 'error_connection'],
  ];
  for (const [err, outcome] of cases) {
    const { handler, logs } = setup({ claudeThrows: err });
    const r = await handler(req(okBody));
    assert.equal(r.status, 503, outcome);
    assert.equal(logs.at(-1).outcome, outcome);
  }
});

test('CIRCLO_VISION_MODEL picks Haiku 5.5 for the comparison run; unknown values fall back to Sonnet 5.5', async () => {
  const h = setup({ env: { CIRCLO_VISION_MODEL: 'claude-haiku-5-5' } });
  await h.handler(req(okBody));
  assert.equal(h.sent[0].model, 'claude-haiku-5-5');
  const bad = setup({ env: { CIRCLO_VISION_MODEL: 'gpt-x' } });
  await bad.handler(req(okBody));
  assert.equal(bad.sent[0].model, 'claude-sonnet-5-5');
});

test('helpers: sniffImage, checkInput, pathsAllowed', () => {
  assert.equal(sniffImage(JPEG), 'image/jpeg');
  assert.equal(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png');
  assert.equal(sniffImage(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')), 'image/webp');
  assert.equal(sniffImage(new TextEncoder().encode('GIF89a')), null);
  assert.equal(checkInput({ listing_id: LISTING, photo_paths: [PATH], note: null }).value.note, '');
  assert.equal(pathsAllowed([PATH], BIZ, LISTING), true);
  assert.equal(pathsAllowed([PATH.toUpperCase()], BIZ, LISTING), false);
});
