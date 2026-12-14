// Run: node --test knowledge/security-engineer/examples/auth-guard.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGuard } from './auth-guard.mjs';

const users = { 'tok-user': 'u1', 'tok-admin': 'a1' };
const roles = { u1: 'user', a1: 'super_admin' };
const usage = {};
const deps = {
  verifyToken: async (t) => (users[t] ? { sub: users[t] } : null),
  loadRole: async (id) => roles[id] ?? null,
  bumpUsage: async (id, kind) => (usage[`${id}:${kind}`] = (usage[`${id}:${kind}`] ?? 0) + 1),
};
const req = (token, extra = {}) => new Request('https://circlo.test/api/x', {
  headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra },
});

test('401 without a token, 401 with a bad token', async () => {
  const guard = makeGuard(deps, {});
  assert.equal((await guard(req())).error.status, 401);
  assert.equal((await guard(req('forged'))).error.status, 401);
});

test('403 for a normal user on super_admin endpoints, even if they claim admin in a header', async () => {
  const guard = makeGuard(deps, {});
  const r = await guard(req('tok-user', { 'x-role': 'super_admin' }), { role: 'super_admin' });
  assert.equal(r.error.status, 403);
  assert.deepEqual((await guard(req('tok-admin'), { role: 'super_admin' })).user, { id: 'a1', role: 'super_admin' });
});

test('429 after the daily AI limit', async () => {
  const guard = makeGuard(deps, {});
  for (let i = 0; i < 10; i++) assert.ok((await guard(req('tok-user'), { usage: 'identify', limit: 10 })).user);
  assert.equal((await guard(req('tok-user'), { usage: 'identify', limit: 10 })).error.status, 429);
});

test('503 when the agents kill switch is off', async () => {
  const guard = makeGuard(deps, { AGENTS_ENABLED: 'false' });
  assert.equal((await guard(req('tok-admin'), { role: 'super_admin', agent: true })).error.status, 503);
});
