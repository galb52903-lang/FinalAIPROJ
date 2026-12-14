import test from 'node:test';
import assert from 'node:assert/strict';
import { makeApi, ApiError } from '../../public/js/api.js';

const res = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status });
const setup = ({ replies, token = 'tok', online = true } = {}) => {
  const calls = [];
  const ttls = [];
  const queue = [...replies];
  const { apiFetch } = makeApi({
    accessToken: async ({ minTtlSeconds }) => { ttls.push(minTtlSeconds); return token; },
    fetchFn: async (path, init) => { calls.push({ path, init }); const r = queue.shift(); if (r instanceof Error) throw r; return r; },
    isOnline: () => online,
  });
  return { apiFetch, calls, ttls };
};

test('adds the bearer token and JSON body', async () => {
  const { apiFetch, calls } = setup({ replies: [res(200, { ok: 1 })] });
  assert.deepEqual(await apiFetch('/api/match', { body: { need_id: 'n' } }), { ok: 1 });
  assert.equal(calls[0].init.headers.authorization, 'Bearer tok');
  assert.equal(calls[0].init.body, '{"need_id":"n"}');
  assert.equal(calls[0].init.method, 'POST');
});

test('GET sends no body; 202 without a body returns null', async () => {
  const { apiFetch, calls } = setup({ replies: [res(200, { agents: [] }), res(202)] });
  await apiFetch('/api/agents', { method: 'GET', body: { x: 1 } });
  assert.equal(calls[0].init.body, undefined);
  assert.equal(await apiFetch('/api/agent-propose', { body: { proposal_id: 'p' } }), null);
});

test('minTtlSeconds is passed to accessToken', async () => {
  const { apiFetch, ttls } = setup({ replies: [res(202)] });
  await apiFetch('/api/agent-propose', { body: {}, minTtlSeconds: 1200 });
  assert.deepEqual(ttls, [1200]);
});

test('non-2xx throws ApiError with status, code and message from the body', async () => {
  const { apiFetch } = setup({ replies: [res(429, { error: 'rate_limited', message: 'Limit reached.' })] });
  await assert.rejects(apiFetch('/api/identify-material', { body: {} }), (e) => e instanceof ApiError && e.status === 429 && e.code === 'rate_limited' && e.message === 'Limit reached.');
});

test('a non-JSON error still gets a friendly message and code by status', async () => {
  const { apiFetch } = setup({ replies: [new Response('<html>', { status: 502 })] });
  await assert.rejects(apiFetch('/api/geocode', { body: {} }), (e) => e.code === 'upstream_error' && !/html/.test(e.message));
});

test('401 retries once with a forced refresh', async () => {
  const { apiFetch, ttls } = setup({ replies: [res(401, { error: 'unauthenticated', message: 'x' }), res(200, { ok: true })] });
  assert.deepEqual(await apiFetch('/api/match', { body: {} }), { ok: true });
  assert.equal(ttls.length, 2);
  assert.ok(ttls[1] > 3600);
  const two = setup({ replies: [res(401, { error: 'unauthenticated', message: 'x' }), res(401, { error: 'unauthenticated', message: 'x' })] });
  await assert.rejects(two.apiFetch('/api/match', { body: {} }), (e) => e.status === 401);
});

test('signed out: 401 ApiError without a network call', async () => {
  const { apiFetch, calls } = setup({ replies: [], token: null });
  await assert.rejects(apiFetch('/api/match', { body: {} }), (e) => e.status === 401 && e.code === 'unauthenticated');
  assert.equal(calls.length, 0);
});

test('offline, and a failed fetch, give code offline; aborts pass through', async () => {
  const off = setup({ replies: [], online: false });
  await assert.rejects(off.apiFetch('/api/match', { body: {} }), (e) => e.code === 'offline');
  const failed = setup({ replies: [new TypeError('Failed to fetch')] });
  await assert.rejects(failed.apiFetch('/api/match', { body: {} }), (e) => e.code === 'offline');
  const abort = setup({ replies: [Object.assign(new Error('a'), { name: 'AbortError' })] });
  await assert.rejects(abort.apiFetch('/api/match', { body: {} }), (e) => e.name === 'AbortError');
});

test('the token is only sent to /api/<name> paths', async () => {
  const { apiFetch, calls } = setup({ replies: [] });
  for (const p of ['https://evil.test/api/x', '//evil.test/api/x', '/other', '/api/a/b', '/api/../x']) await assert.rejects(apiFetch(p), TypeError);
  assert.equal(calls.length, 0);
});

test('raw returns the Response for streaming', async () => {
  const { apiFetch } = setup({ replies: [new Response('data', { status: 200 })] });
  const r = await apiFetch('/api/agent-chat', { body: {}, raw: true });
  assert.equal(await r.text(), 'data');
});
