import test from 'node:test';
import assert from 'node:assert/strict';
import { json, error, stream, readJson, requireMethod, pgError, SECURITY_HEADERS } from '../../netlify/functions/_lib/http.mjs';

const post = (body, headers = {}) => new Request('https://x.test/api/a', { method: 'POST', body, headers });

test('json sets status, body and no-store headers', async () => {
  const r = json(200, { ok: true });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.match(r.headers.get('content-type'), /application\/json/);
  assert.deepEqual(await r.json(), { ok: true });
});

test('error body is { error, message }', async () => {
  const r = error(404, 'not_found', 'No such need.');
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { error: 'not_found', message: 'No such need.' });
});

test('readJson returns a parsed object', async () => {
  const r = await readJson(post('{"a":1}'));
  assert.deepEqual(r.body, { a: 1 });
});

test('readJson rejects bad input with 400 bad_request', async () => {
  for (const raw of ['', '   ', 'nope', '[1]', '"s"', 'null']) {
    const r = await readJson(post(raw || undefined));
    assert.equal(r.error.status, 400, raw);
    assert.equal((await r.error.json()).error, 'bad_request');
  }
});

test('readJson enforces maxBytes by header and by streaming', async () => {
  const big = JSON.stringify({ s: 'x'.repeat(200) });
  assert.equal((await readJson(post(big), { maxBytes: 100 })).error.status, 400);
  const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(big)); c.close(); } });
  const req = new Request('https://x.test/', { method: 'POST', body: stream, duplex: 'half' });
  assert.equal((await readJson(req, { maxBytes: 100 })).error.status, 400);
  assert.deepEqual((await readJson(post('{"a":1}'), { maxBytes: 100 })).body, { a: 1 });
});

test('requireMethod allows or returns 405 with Allow', async () => {
  assert.equal(requireMethod(post('{}'), 'POST'), null);
  assert.equal(requireMethod(post('{}'), ['get', 'post']), null);
  const r = requireMethod(new Request('https://x.test/'), 'POST');
  assert.equal(r.status, 405);
  assert.equal(r.headers.get('allow'), 'POST');
  assert.equal((await r.json()).error, 'method_not_allowed');
});

test('pgError maps Postgres codes', async () => {
  const cases = [['42501', 403, 'forbidden'], ['28000', 401, 'unauthenticated'], ['54000', 429, 'rate_limited'],
    ['P0002', 409, 'conflict'], ['22023', 400, 'bad_request'], ['XX000', 500, 'internal_error'], [undefined, 500, 'internal_error']];
  for (const [code, status, name] of cases) {
    const r = pgError({ code, message: 'raw' });
    assert.equal(r.status, status, String(code));
    assert.equal((await r.json()).error, name);
  }
});

test('pgError shows deliberate limit messages, hides internals', async () => {
  assert.equal((await pgError({ code: '54000', message: 'Daily limit reached' }).json()).message, 'Daily limit reached');
  const b = await pgError({ code: '42501', message: 'permission denied for table secret_stuff' }).json();
  assert.doesNotMatch(b.message, /secret_stuff/);
  const c = await pgError({ code: 'XX000', message: 'relation "x" stack at line 3' }).json();
  assert.doesNotMatch(c.message, /relation/);
  assert.equal(pgError(null).status, 500);
});

const EXPECTED = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
  'strict-transport-security': 'max-age=31536000',
};

function assertSecure(r, type) {
  for (const [k, v] of Object.entries(EXPECTED)) assert.equal(r.headers.get(k), v, k);
  assert.equal(r.headers.get('content-type'), type);
  for (const [k] of r.headers) assert.ok(!k.startsWith('access-control-'), `unexpected ${k}`);
}

test('every helper sets the security headers', async () => {
  const J = 'application/json; charset=utf-8';
  assertSecure(json(200, {}), J);
  assertSecure(json(204), J);
  assertSecure(error(400, 'bad_request', 'x'), J);
  assertSecure(requireMethod(new Request('https://x.test/'), 'POST'), J);
  assertSecure((await readJson(post('nope'))).error, J);
  assertSecure(pgError({ code: '42501' }), J);
  assertSecure(pgError(null), J);
  assertSecure(stream(new ReadableStream()), 'text/event-stream; charset=utf-8');
  assert.deepEqual({ ...SECURITY_HEADERS }, EXPECTED);
});

test('callers cannot override security headers or add CORS', () => {
  const r = json(200, {}, { 'cache-control': 'public', 'Access-Control-Allow-Origin': '*', 'content-type': 'text/html', 'retry-after': '5' });
  assertSecure(r, 'application/json; charset=utf-8');
  assert.equal(r.headers.get('retry-after'), '5');
});

test('error bodies never echo the input', async () => {
  const evil = '<script>alert(1)</script>SECRET';
  const bad = await readJson(post(evil));
  assert.doesNotMatch(JSON.stringify(await bad.error.json()), /script|SECRET/);
  const m = await requireMethod(new Request('https://x.test/', { method: 'PATCH' }), 'POST').json();
  assert.doesNotMatch(JSON.stringify(m), /PATCH/);
});

test('pgError shows database text only for known Circlo prefixes', async () => {
  const { pgError: pg } = await import('../../netlify/functions/_lib/http.mjs');
  const known = await pg({ code: '54000', message: 'listing_limit_new_account: 5 a day' }).json();
  assert.match(known.message, /^listing_limit_new_account/);
  const builtin = await pg({ code: '22023', message: 'invalid parameter "x" in internal function foo()' }).json();
  assert.doesNotMatch(builtin.message, /internal function/);
});
