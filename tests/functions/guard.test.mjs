import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGuard, identifyLimit, DAILY_LIMITS } from '../../netlify/functions/_lib/guard.mjs';
import { makeDeps, supabaseEnv } from '../../netlify/functions/_lib/supabase.mjs';
import { createFakeSupabase, TEST_ENV } from '../helpers/fake-supabase.mjs';
import { makeRequest, expectError } from '../helpers/fake-request.mjs';

function setup(env = {}) {
  const fake = createFakeSupabase({
    tables: { profiles: [
      { id: 'u1', role: 'user', business_id: 'b1', businesses: { verification: 'none' } },
      { id: 'u2', role: 'user', business_id: 'b2', businesses: { verification: 'verified' } },
      { id: 'u3', role: 'user', business_id: null, businesses: null },
      { id: 'a1', role: 'super_admin', business_id: null, businesses: null },
    ] },
    rpc: { bump_ai_usage: ({ p_kind }, { userId }) => fake.counter(`${userId}:${p_kind}`) },
  });
  const guard = makeGuard((t) => makeDeps(fake.createClient, TEST_ENV, t), env);
  return { fake, guard, req: (token, headers) => makeRequest('/api/x', { token, headers }) };
}

test('401 without a token, with a malformed header, and with a forged token', async () => {
  const { guard, req } = setup();
  await expectError((await guard(req())).error, 401, 'unauthenticated');
  await expectError((await guard(makeRequest('/api/x', { headers: { authorization: 'Basic abc' } }))).error, 401, 'unauthenticated');
  await expectError((await guard(req('forged.jwt.token'))).error, 401, 'unauthenticated');
});

test('anonymous Supabase users are refused', async () => {
  const { guard, req, fake } = setup();
  await expectError((await guard(req(fake.tokenFor('u1', { is_anonymous: true })))).error, 401, 'unauthenticated');
});

test('happy path: user, role from the database, the caller client is returned', async () => {
  const { guard, req, fake } = setup();
  const g = await guard(req(fake.tokenFor('u1')));
  assert.deepEqual(g.user, { id: 'u1', role: 'user', businessId: 'b1' });
  assert.ok(g.supabase.from);
  const create = fake.calls.find((c) => c.type === 'createClient');
  assert.equal(create.key, TEST_ENV.SUPABASE_PUBLISHABLE_KEY);
  assert.match(create.options.global.headers.Authorization, /^Bearer /);
});

test('role comes from profiles: a client header or metadata claim cannot make an admin', async () => {
  const { guard, req, fake } = setup();
  const tok = fake.tokenFor('u1', { user_metadata: { role: 'super_admin' }, app_metadata: { role: 'super_admin' } });
  await expectError((await guard(req(tok, { 'x-role': 'super_admin' }), { role: 'super_admin' })).error, 403, 'forbidden');
  assert.equal((await guard(req(fake.tokenFor('a1')), { role: 'super_admin' })).user.role, 'super_admin');
});

test('403 when there is no profile, 403 without a business when one is required', async () => {
  const { guard, req, fake } = setup();
  await expectError((await guard(req(fake.tokenFor('ghost')))).error, 403, 'forbidden');
  await expectError((await guard(req(fake.tokenFor('u3')), { business: true })).error, 403, 'forbidden');
  assert.ok((await guard(req(fake.tokenFor('u1')), { business: true })).user);
});

test('503 when the database fails or the Supabase settings are wrong, never a 403', async () => {
  const { guard, req, fake } = setup();
  fake.failTables.add('profiles');
  await expectError((await guard(req(fake.tokenFor('u1')))).error, 503, 'unavailable');
  const broken = makeGuard((t) => makeDeps(fake.createClient, { SUPABASE_URL: 'x' }, t));
  await expectError((await broken(req(fake.tokenFor('u1')))).error, 503, 'unavailable');
});

test('429 after the daily limit, with the shared error shape', async () => {
  const { guard, req, fake } = setup();
  const tok = fake.tokenFor('u1');
  for (let i = 0; i < 10; i += 1) assert.ok((await guard(req(tok), { usage: 'identify', limit: 10 })).user);
  const over = await guard(req(tok), { usage: 'identify', limit: 10 });
  const body = await expectError(over.error, 429, 'rate_limited');
  assert.match(body.message, /\(10\)/);
});

test('identify limit is 10, or 30 for a verified business (decision 0006)', async () => {
  const { guard, req, fake } = setup();
  assert.deepEqual(['none', 'email', 'verified'].map(identifyLimit), [10, 10, 30]);
  assert.equal(DAILY_LIMITS.agent_chat, 50);
  const t1 = fake.tokenFor('u1'); const t2 = fake.tokenFor('u2');
  for (let i = 0; i < 10; i += 1) await guard(req(t1), { usage: 'identify', limit: identifyLimit });
  assert.equal((await guard(req(t1), { usage: 'identify', limit: identifyLimit })).error.status, 429);
  for (let i = 0; i < 30; i += 1) assert.ok((await guard(req(t2), { usage: 'identify', limit: identifyLimit })).user);
  assert.equal((await guard(req(t2), { usage: 'identify', limit: identifyLimit })).error.status, 429);
});

test('a failing usage counter fails closed, mapping Postgres codes', async () => {
  const { guard, req, fake } = setup();
  fake.rpcHandlers.bump_ai_usage = () => { throw Object.assign(new Error('not allowed'), { code: '42501' }); };
  assert.equal((await guard(req(fake.tokenFor('u1')), { usage: 'agent_chat', limit: 50 })).error.status, 403);
  fake.rpcHandlers.bump_ai_usage = () => { throw new Error('boom'); };
  assert.equal((await guard(req(fake.tokenFor('u1')), { usage: 'identify', limit: 10 })).error.status, 503);
});

test('503 for agent endpoints when AGENTS_ENABLED=false', async () => {
  const { guard, req, fake } = setup({ AGENTS_ENABLED: 'false' });
  await expectError((await guard(req(fake.tokenFor('a1')), { role: 'super_admin', agent: true })).error, 503, 'unavailable');
  assert.ok((await guard(req(fake.tokenFor('a1')), { role: 'super_admin' })).user);
});

test('errors never contain the token or stack traces', async () => {
  const { guard, req } = setup();
  const r = await guard(req('secret.token.value'));
  const text = await r.error.text();
  assert.ok(!text.includes('secret.token.value') && !/at .*\.mjs/.test(text));
});

test('supabaseEnv refuses a secret key variable and a non-publishable key', () => {
  assert.ok(supabaseEnv(TEST_ENV));
  assert.throws(() => supabaseEnv({ ...TEST_ENV, SUPABASE_SECRET_KEY: 'x' }), /decision 0010/);
  assert.throws(() => supabaseEnv({ ...TEST_ENV, SUPABASE_SERVICE_ROLE_KEY: 'x' }));
  assert.throws(() => supabaseEnv({ ...TEST_ENV, SUPABASE_PUBLISHABLE_KEY: 'sb_secret_x' }));
  assert.throws(() => supabaseEnv({ ...TEST_ENV, SUPABASE_URL: 'https://evil.test' }));
});
