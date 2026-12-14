// Run: node --test knowledge/supabase-auth-engineer/examples/auth-client.test.mjs
// A fake supabase client records every call; no network, no keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeAuth, browserClientOptions, assertPublishableKey, redirectUrl, safeNext, friendlyError, readAuthError, canOpenAgents,
} from './auth-client.mjs';

const ORIGIN = 'https://circlo.netlify.app';
const ALLOWED = [ORIGIN, 'http://localhost:8888'];

function fakeSupabase(results = {}) {
  const calls = [];
  const rec = (name) => async (...args) => { calls.push([name, ...args]); return results[name] ?? { data: {}, error: null }; };
  return {
    calls,
    auth: {
      signUp: rec('signUp'), signInWithPassword: rec('signInWithPassword'), signInWithOAuth: rec('signInWithOAuth'),
      resetPasswordForEmail: rec('resetPasswordForEmail'), updateUser: rec('updateUser'), signOut: rec('signOut'),
      verifyOtp: rec('verifyOtp'), getSession: rec('getSession'),
    },
    from: (table) => ({ select: (cols) => ({ single: async () => { calls.push(['from', table, cols]); return results.profile ?? { data: null, error: { code: 'PGRST116' } }; } }) }),
  };
}

test('client uses PKCE and detects the session in the URL', () => {
  assert.deepEqual(browserClientOptions().auth, { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true });
});

test('only a publishable key is accepted in the browser', () => {
  assert.equal(assertPublishableKey('sb_publishable_abc'), 'sb_publishable_abc');
  assert.throws(() => assertPublishableKey('sb_secret_abc'));
  assert.throws(() => assertPublishableKey('eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.x'));
  assert.throws(() => assertPublishableKey(undefined));
});

test('redirects stay on our own origins and paths', () => {
  assert.equal(redirectUrl(ORIGIN, '/auth/confirm', ALLOWED), 'https://circlo.netlify.app/auth/confirm');
  assert.equal(redirectUrl('http://localhost:8888', '/auth/callback', ALLOWED), 'http://localhost:8888/auth/callback');
  assert.throws(() => redirectUrl('https://evil.example', '/auth/confirm', ALLOWED));
  assert.equal(safeNext('//evil.example/x'), '/');
  assert.equal(safeNext('/\\evil.example'), '/');
  assert.equal(safeNext('https://evil.example'), '/');
  assert.equal(safeNext('/listings/new?x=1'), '/listings/new?x=1');
});

test('sign up sends display_name only and the confirm redirect', async () => {
  const sb = fakeSupabase({ signUp: { data: { session: null }, error: null } });
  const auth = makeAuth(sb, { origin: ORIGIN, allowedOrigins: ALLOWED });
  const r = await auth.signUp({ email: 'ana@acme.test', password: 'correct horse 9!', displayName: '  Ana  ' });
  assert.deepEqual(r, { ok: true, needsEmailConfirmation: true });
  const [, arg] = sb.calls[0];
  assert.deepEqual(arg.options, { data: { display_name: 'Ana' }, emailRedirectTo: `${ORIGIN}/auth/confirm` });
  assert.equal('role' in arg.options.data, false);
});

test('sign up validates before calling Supabase', async () => {
  const sb = fakeSupabase();
  const auth = makeAuth(sb, { origin: ORIGIN, allowedOrigins: ALLOWED });
  assert.equal((await auth.signUp({ email: 'not-an-email', password: 'long enough 123' })).field, 'email');
  assert.equal((await auth.signUp({ email: 'a@b.co', password: 'short' })).field, 'password');
  assert.equal(sb.calls.length, 0);
});

test('log in maps Supabase error codes to plain copy', async () => {
  const sb = fakeSupabase({ signInWithPassword: { data: {}, error: { code: 'invalid_credentials', message: 'Invalid login credentials' } } });
  const r = await makeAuth(sb, { origin: ORIGIN, allowedOrigins: ALLOWED }).signIn({ email: 'a@b.co', password: 'x' });
  assert.equal(r.ok, false);
  assert.match(r.message, /don’t match/);
  assert.match(friendlyError({ code: 'something_new' }), /Something went wrong/);
  assert.equal(friendlyError(null), null);
});

test('Continue with Google calls signInWithOAuth with provider google and a safe callback', async () => {
  const sb = fakeSupabase();
  await makeAuth(sb, { origin: ORIGIN, allowedOrigins: ALLOWED }).signInWithGoogle('//evil.example');
  const [name, arg] = sb.calls[0];
  assert.equal(name, 'signInWithOAuth');
  assert.equal(arg.provider, 'google');
  assert.equal(arg.options.redirectTo, `${ORIGIN}/auth/callback?next=%2F`);
  assert.equal('scopes' in arg.options, false, 'default scopes only (openid, email, profile)');
});

test('forgot password gives the same answer whether or not the account exists', async () => {
  const a = makeAuth(fakeSupabase(), { origin: ORIGIN, allowedOrigins: ALLOWED });
  const b = makeAuth(fakeSupabase({ resetPasswordForEmail: { data: {}, error: { code: 'user_not_found' } } }), { origin: ORIGIN, allowedOrigins: ALLOWED });
  const ra = await a.sendPasswordReset('known@acme.test');
  const rb = await b.sendPasswordReset('unknown@acme.test');
  assert.deepEqual(ra, rb);
  const limited = makeAuth(fakeSupabase({ resetPasswordForEmail: { data: {}, error: { code: 'over_email_send_rate_limit' } } }), { origin: ORIGIN, allowedOrigins: ALLOWED });
  assert.equal((await limited.sendPasswordReset('a@b.co')).ok, false);
});

test('reset link goes to the update-password page', async () => {
  const sb = fakeSupabase();
  await makeAuth(sb, { origin: ORIGIN, allowedOrigins: ALLOWED }).sendPasswordReset('a@b.co');
  assert.deepEqual(sb.calls[0], ['resetPasswordForEmail', 'a@b.co', { redirectTo: `${ORIGIN}/auth/update-password` }]);
});

test('sign out is local to this device', async () => {
  const sb = fakeSupabase();
  await makeAuth(sb, { origin: ORIGIN, allowedOrigins: ALLOWED }).signOut();
  assert.deepEqual(sb.calls[0], ['signOut', { scope: 'local' }]);
});

test('email links: token_hash is verified; errors and bad types are refused', async () => {
  const sb = fakeSupabase();
  const auth = makeAuth(sb, { origin: ORIGIN, allowedOrigins: ALLOWED });
  const ok = await auth.confirmFromEmailLink(`${ORIGIN}/auth/confirm?token_hash=abc&type=recovery`);
  assert.deepEqual(ok, { ok: true, next: '/auth/update-password' });
  assert.deepEqual(sb.calls[0], ['verifyOtp', { token_hash: 'abc', type: 'recovery' }]);
  const signup = await auth.confirmFromEmailLink(`${ORIGIN}/auth/confirm?token_hash=abc&type=email&next=//evil.example`);
  assert.equal(signup.next, '/');
  assert.equal((await auth.confirmFromEmailLink(`${ORIGIN}/auth/confirm?token_hash=abc&type=invite`)).ok, false);
  const expired = await auth.confirmFromEmailLink(`${ORIGIN}/auth/confirm#error=access_denied&error_code=otp_expired`);
  assert.match(expired.message, /expired/);
  assert.equal(readAuthError(new URL(`${ORIGIN}/?error_code=bad_code_verifier`)), 'bad_code_verifier');
});

test('auth header carries only the access token; the Agents link needs super_admin', async () => {
  const sb = fakeSupabase({ getSession: { data: { session: { access_token: 'jwt-1' } }, error: null } });
  assert.deepEqual(await makeAuth(sb, { origin: ORIGIN, allowedOrigins: ALLOWED }).authHeader(), { Authorization: 'Bearer jwt-1' });
  assert.deepEqual(await makeAuth(fakeSupabase({ getSession: { data: { session: null } } }), { origin: ORIGIN, allowedOrigins: ALLOWED }).authHeader(), {});
  assert.equal(canOpenAgents({ role: 'super_admin' }), true);
  assert.equal(canOpenAgents({ role: 'user' }), false);
  assert.equal(canOpenAgents(null), false);
});
