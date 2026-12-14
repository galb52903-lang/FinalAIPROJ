// Run: node --test knowledge/supabase-auth-engineer/examples/function-deps.test.mjs
// End to end with the security engineer's guard, against a fake supabase-js client.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDeps, supabaseEnv } from './function-deps.mjs';
import { makeGuard, identifyLimit } from '../../security-engineer/examples/auth-guard.mjs';

const ENV = { SUPABASE_URL: 'https://abcdefghij.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' };
const TOKENS = { 'jwt-user': { sub: 'u1' }, 'jwt-admin': { sub: 'a1' }, 'jwt-anon': { sub: 'x1', is_anonymous: true } };
const DB = { profiles: { u1: { role: 'user', businesses: { verification: 'none' } }, a1: { role: 'super_admin', businesses: null } } };

function fakeCreateClient(log) {
  return (url, key, options) => {
    log.push({ url, key, options });
    const token = options.global.headers.Authorization.slice(7);
    const caller = TOKENS[token]?.sub;
    let count = 0;
    return {
      auth: { getClaims: async (t) => (TOKENS[t] ? { data: { claims: TOKENS[t] }, error: null } : { data: null, error: { code: 'bad_jwt' } }) },
      // RLS stand-in: a user only ever sees their own profile row.
      from: () => ({ select: () => ({ eq: (_c, id) => ({ single: async () => (id === caller && DB.profiles[id] ? { data: DB.profiles[id], error: null } : { data: null, error: { code: 'PGRST116' } }) }) }) }),
      rpc: async (name, args) => { log.push({ rpc: name, args }); return { data: ++count, error: null }; },
    };
  };
}

const req = (token) => new Request('https://circlo.test/api/identify-material', { headers: token ? { authorization: `Bearer ${token}` } : {} });
async function run(token, opts) {
  const log = [];
  const deps = makeDeps(fakeCreateClient(log), ENV, token ?? '');
  return { result: await makeGuard(deps, {})(req(token), opts), log };
}

test('env: publishable key only; a secret-key variable is refused', () => {
  assert.deepEqual(supabaseEnv(ENV), { url: ENV.SUPABASE_URL, key: 'sb_publishable_test' });
  assert.throws(() => supabaseEnv({ ...ENV, SUPABASE_PUBLISHABLE_KEY: 'sb_secret_x' }));
  assert.throws(() => supabaseEnv({ ...ENV, SUPABASE_SECRET_KEY: 'anything' }));
  assert.throws(() => supabaseEnv({ ...ENV, SUPABASE_SERVICE_ROLE_KEY: 'anything' }));
  assert.throws(() => supabaseEnv({ ...ENV, SUPABASE_URL: 'https://evil.example' }));
});

test('the client is created per request with the caller token and no session storage', async () => {
  const { log } = await run('jwt-user', {});
  assert.equal(log[0].key, 'sb_publishable_test');
  assert.equal(log[0].options.global.headers.Authorization, 'Bearer jwt-user');
  assert.equal(log[0].options.auth.persistSession, false);
});

test('401 without or with a bad token; anonymous users refused', async () => {
  assert.equal((await run(null, {})).result.error.status, 401);
  assert.equal((await run('forged', {})).result.error.status, 401);
  assert.equal((await run('jwt-anon', {})).result.error.status, 401);
});

test('role comes from the profiles row: user gets 403 on super_admin endpoints', async () => {
  assert.equal((await run('jwt-user', { role: 'super_admin' })).result.error.status, 403);
  assert.deepEqual((await run('jwt-admin', { role: 'super_admin' })).result.user, { id: 'a1', role: 'super_admin' });
});

test('usage is bumped through the RPC with the user JWT', async () => {
  const { result, log } = await run('jwt-user', { usage: 'identify', limit: identifyLimit });
  assert.ok(result.user);
  assert.deepEqual(log.find((l) => l.rpc), { rpc: 'bump_ai_usage', args: { p_kind: 'identify' } });
});
