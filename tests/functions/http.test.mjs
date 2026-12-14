import test from 'node:test';
import assert from 'node:assert/strict';
import { json, error, readJson, requireMethod, pgError } from '../../netlify/functions/_lib/http.mjs';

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
