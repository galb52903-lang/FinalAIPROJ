import test from 'node:test';
import assert from 'node:assert/strict';
import { makeAuthService, safeNext, validatePassword, friendlyError, readAuthError, COPY } from '../../public/js/auth.js';
import { createFakeBrowserClient } from '../helpers/fake-supabase.mjs';

const ORIGIN = 'https://circlo.test';
const mk = (opts = {}, clientOpts = {}) => {
  const client = createFakeBrowserClient(clientOpts);
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const auth = makeAuthService(() => client, { origin: ORIGIN, isOnline: () => true, storage, ...opts });
  return { client, auth, store };
};

test('safeNext allows same-site paths only', () => {
  assert.equal(safeNext('/listing/abc?x=1'), '/listing/abc?x=1');
  for (const bad of ['//evil.test', '/\\evil', 'https://evil.test', 'javascript:alert(1)', '/auth/confirm', '/.//evil.example', '/..//evil.example', '/a/../b', '/./x', '/x/..', null, 42]) assert.equal(safeNext(bad), '/');
});

test('password rule: 10+ chars with letters and digits', () => {
  assert.ok(validatePassword('short1'));
  assert.ok(validatePassword('onlyletterslong'));
  assert.ok(validatePassword('1234567890123'));
  assert.equal(validatePassword('correct horse 7'), null);
  assert.ok(validatePassword('a1'.repeat(40)));
});

test('friendly errors never show raw server text', () => {
  assert.equal(friendlyError({ code: 'invalid_credentials', message: 'SQL leak' }), COPY.invalid_credentials);
  assert.equal(friendlyError({ code: 'weird', message: 'raw' }), COPY.generic);
  assert.equal(friendlyError({ name: 'AuthRetryableFetchError', status: 0 }), COPY.offline);
});

test('signUp: validates, sends display_name only, same answer for existing accounts', async () => {
  const { client, auth } = mk();
  assert.equal((await auth.signUp({ email: 'bad', password: 'correct horse 7' })).field, 'email');
  assert.equal((await auth.signUp({ email: 'a@b.co', password: 'weak' })).field, 'password');
  const r = await auth.signUp({ email: ' a@b.co ', password: 'correct horse 7', displayName: ' Ana ' });
  assert.deepEqual([r.ok, r.needsEmailConfirmation], [true, true]);
  const [, args] = client.calls.find((c) => c[0] === 'signUp');
  assert.equal(args.email, 'a@b.co');
  assert.deepEqual(args.options.data, { display_name: 'Ana' });
  assert.equal(args.options.emailRedirectTo, `${ORIGIN}/auth/confirm`);
  assert.ok(!JSON.stringify(args).includes('role'));
  client.next.signUp = { data: {}, error: { code: 'user_already_exists' } };
  const again = await auth.signUp({ email: 'a@b.co', password: 'correct horse 7' });
  assert.deepEqual([again.ok, again.needsEmailConfirmation], [true, true]);
});

test('signIn: success, wrong password, unconfirmed email, offline', async () => {
  const { client, auth } = mk();
  assert.equal((await auth.signIn({ email: 'a@b.co', password: 'x' })).ok, true);
  client.next.signInWithPassword = { data: {}, error: { code: 'invalid_credentials' } };
  const bad = await auth.signIn({ email: 'a@b.co', password: 'x' });
  assert.deepEqual([bad.ok, bad.message], [false, COPY.invalid_credentials]);
  client.next.signInWithPassword = { data: {}, error: { code: 'email_not_confirmed' } };
  assert.equal((await auth.signIn({ email: 'a@b.co', password: 'x' })).code, 'email_not_confirmed');
  const off = makeAuthService(() => client, { origin: ORIGIN, isOnline: () => false });
  assert.equal((await off.signIn({ email: 'a@b.co', password: 'x' })).code, 'offline');
});

test('a thrown network failure becomes the offline message', async () => {
  const { client, auth } = mk();
  client.auth.signInWithPassword = async () => { throw Object.assign(new Error('x'), { name: 'AuthRetryableFetchError', status: 0 }); };
  assert.equal((await auth.signIn({ email: 'a@b.co', password: 'x' })).code, 'offline');
});

test('Google: provider google, no scopes, redirect without query, next kept in storage', async () => {
  const { client, auth, store } = mk();
  assert.equal((await auth.signInWithGoogle('/sell')).ok, true);
  const [, a] = client.calls.find((c) => c[0] === 'signInWithOAuth');
  assert.deepEqual(a, { provider: 'google', options: { redirectTo: `${ORIGIN}/auth/callback` } });
  assert.equal(store.size, 1);
  assert.equal(auth.takeNext(), '/sell');
  assert.equal(auth.takeNext(), '/');
  const hostile = await mk().auth.signInWithGoogle('//evil.test');
  assert.equal(hostile.ok, true);
});

test('redirects outside the allowed origin throw', async () => {
  const { client } = mk();
  const svc = makeAuthService(() => client, { origin: 'https://evil.test', allowedOrigins: [ORIGIN], isOnline: () => true });
  const r = await svc.signUp({ email: 'a@b.co', password: 'correct horse 7' });
  assert.equal(r.ok, false);
});

test('forgot password gives the same answer for any address, but reports rate limits', async () => {
  const { client, auth } = mk();
  const ok = await auth.sendPasswordReset('a@b.co');
  assert.equal(ok.ok, true);
  assert.equal(client.calls.find((c) => c[0] === 'resetPasswordForEmail')[2].redirectTo, `${ORIGIN}/auth/update-password`);
  client.next.resetPasswordForEmail = { data: {}, error: { code: 'user_not_found' } };
  assert.equal((await auth.sendPasswordReset('nobody@b.co')).ok, true);
  client.next.resetPasswordForEmail = { data: {}, error: { code: 'over_email_send_rate_limit' } };
  assert.equal((await auth.sendPasswordReset('a@b.co')).message, COPY.over_email_send_rate_limit);
});

test('updatePassword enforces the rule, then calls updateUser', async () => {
  const { client, auth } = mk();
  assert.equal((await auth.updatePassword('short')).field, 'password');
  assert.equal((await auth.updatePassword('correct horse 7')).ok, true);
  assert.deepEqual(client.calls.at(-1), ['updateUser', { password: 'correct horse 7' }]);
});

test('signOut is local scope', async () => {
  const { client, auth } = mk();
  await auth.signOut();
  assert.deepEqual(client.calls.at(-1), ['signOut', { scope: 'local' }]);
});

test('confirmFromEmailLink: verifyOtp with token_hash, next by type, errors from the URL', async () => {
  const { client, auth } = mk();
  const ok = await auth.confirmFromEmailLink(`${ORIGIN}/auth/confirm?token_hash=abc&type=email&next=/sell`);
  assert.deepEqual([ok.ok, ok.next], [true, '/sell']);
  assert.deepEqual(client.calls.at(-1), ['verifyOtp', { token_hash: 'abc', type: 'email' }]);
  const rec = await auth.confirmFromEmailLink(`${ORIGIN}/auth/confirm?token_hash=abc&type=recovery&next=//evil.test`);
  assert.equal(rec.next, '/auth/update-password');
  const evil = await auth.confirmFromEmailLink(`${ORIGIN}/auth/confirm?token_hash=abc&type=email&next=//evil.test`);
  assert.equal(evil.next, '/');
  for (const href of [`${ORIGIN}/auth/confirm`, `${ORIGIN}/auth/confirm?token_hash=a&type=magiclink`, 'not a url']) assert.equal((await auth.confirmFromEmailLink(href)).message, COPY.otp_expired);
  assert.equal((await auth.confirmFromEmailLink(`${ORIGIN}/auth/confirm#error_code=otp_expired`)).message, COPY.otp_expired);
  client.next.verifyOtp = { data: {}, error: { code: 'otp_expired' } };
  assert.equal((await auth.confirmFromEmailLink(`${ORIGIN}/auth/confirm?token_hash=abc&type=email`)).ok, false);
  assert.equal(readAuthError(new URL(`${ORIGIN}/x?error_code=bad_code_verifier`)), 'bad_code_verifier');
});

test('getProfile reads the role from the profiles table, never user_metadata, and caches', async () => {
  const { client, auth } = mk({}, { session: createFakeBrowserClient().makeSession({ id: 'u1', email: 'a@b.co', user_metadata: { role: 'super_admin' } }) });
  client.tables.profiles = [{ id: 'u1', display_name: 'Ana', role: 'user', business_id: null }];
  const p = await auth.getProfile();
  assert.equal(p.role, 'user');
  assert.equal(auth.isSuperAdmin(p), false);
  client.tables.profiles[0].role = 'super_admin';
  assert.equal((await auth.getProfile()).role, 'user'); // cached
  assert.equal((await auth.getProfile({ refresh: true })).role, 'super_admin');
  await auth.signOut();
  assert.equal(await auth.getProfile(), null);
});

test('accessToken refreshes when the token expires within minTtlSeconds', async () => {
  const c0 = createFakeBrowserClient();
  const session = c0.makeSession({ id: 'u1' }, 600);
  const { client, auth } = mk({}, { session });
  assert.equal(await auth.accessToken(), session.access_token);
  assert.ok(!client.calls.some((c) => c[0] === 'refreshSession'));
  const t = await auth.accessToken({ minTtlSeconds: 1200 });
  assert.notEqual(t, session.access_token);
  assert.equal(client.calls.filter((c) => c[0] === 'refreshSession').length, 1);
  await auth.signOut();
  assert.equal(await auth.accessToken(), null);
});

test('accessToken is null when the refresh fails', async () => {
  const session = createFakeBrowserClient().makeSession({ id: 'u1' }, 10);
  const { client, auth } = mk({}, { session });
  client.next.refreshSession = { data: { session: null }, error: { message: 'x' } };
  assert.equal(await auth.accessToken(), null);
});

test('onAuthChange passes (session, event) and unsubscribes', async () => {
  const { client, auth } = mk();
  const seen = [];
  const off = auth.onAuthChange((session, event) => seen.push([event, Boolean(session)]));
  await new Promise((r) => setTimeout(r, 5));
  await auth.signIn({ email: 'a@b.co', password: 'x' });
  await new Promise((r) => setTimeout(r, 5));
  off();
  await auth.signOut();
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(seen, [['SIGNED_IN', true]]);
});

test('resendConfirmation uses the signup type and the confirm redirect', async () => {
  const { client, auth } = mk();
  assert.equal((await auth.resendConfirmation('a@b.co')).ok, true);
  assert.deepEqual(client.calls.at(-1)[1], { type: 'signup', email: 'a@b.co', options: { emailRedirectTo: `${ORIGIN}/auth/confirm` } });
});
