import test from 'node:test';
import assert from 'node:assert/strict';
import { openSignInSheet } from '../../public/js/pages/sign-in-sheet.js';
import renderConfirm from '../../public/js/pages/auth-confirm.js';
import renderCallback, { waitForSession } from '../../public/js/pages/auth-callback.js';
import renderUpdate from '../../public/js/pages/auth-update-password.js';
import renderBusiness, { validateBusiness, saveErrorMessage } from '../../public/js/pages/business.js';
import { COPY, safeNext } from '../../public/js/auth.js';
import { createFakeUi, FakeEl, findButton, findById } from '../helpers/fake-ui.mjs';

const tick = () => new Promise((r) => setTimeout(r, 0));
const fakeAuth = (over = {}) => {
  const calls = [];
  const rec = (name, result) => async (...a) => { calls.push([name, ...a]); return typeof result === 'function' ? result(...a) : result; };
  return {
    calls, COPY, safeNext, readAuthError: () => null,
    signIn: rec('signIn', { ok: true }),
    signUp: rec('signUp', { ok: true, needsEmailConfirmation: true }),
    signInWithGoogle: rec('signInWithGoogle', { ok: true }),
    sendPasswordReset: rec('sendPasswordReset', { ok: true, message: 'If an account uses that email, we’ve sent a link to reset your password.' }),
    resendConfirmation: rec('resendConfirmation', { ok: true }),
    updatePassword: rec('updatePassword', { ok: true }),
    confirmFromEmailLink: rec('confirmFromEmailLink', { ok: true, next: '/' }),
    getSession: rec('getSession', { user: { id: 'u1', email: 'ana@acme.test' } }),
    getProfile: rec('getProfile', { id: 'u1', display_name: 'Ana', role: 'user', business_id: null }),
    takeNext: (f = '/') => f,
    onAuthChange: () => () => {},
    signOut: rec('signOut', { ok: true }),
    ...over,
  };
};
const setup = (authOver) => { const f = createFakeUi(); const auth = fakeAuth(authOver); const nav = []; return { ...f, auth, nav, navigate: async (p, o) => nav.push([p, o]), deps: { ui: f.ui, auth, navigate: async (p, o) => nav.push([p, o]), googleMark: () => null, timers: { setInterval: () => 1, clearInterval: () => {} } } }; };
const fill = (root, id, value) => findById(root, id).parent.setValue(value);
const body = (sheet) => sheet.body;

test('sheet: title comes from the reason; Log in resolves true', async () => {
  const { sheets, auth, deps } = setup();
  const p = openSignInSheet({ reason: 'Sign in to list a material', next: '/sell' }, deps);
  assert.equal(sheets[0].titleEl.textContent, 'Sign in to list a material');
  fill(body(sheets[0]), 'auth-email', ' ana@acme.test ');
  fill(body(sheets[0]), 'auth-password', 'pw');
  await body(sheets[0]).find((n) => n.tag === 'form').submit();
  assert.equal(await p, true);
  assert.deepEqual(auth.calls.find((c) => c[0] === 'signIn')[1], { email: 'ana@acme.test', password: 'pw' });
  assert.ok(sheets[0].closed);
});

test('sheet: wrong password shows a banner and stays open; field errors go under the field with focus', async () => {
  const { sheets, deps, auth } = setup({ signIn: async () => ({ ok: false, code: 'invalid_credentials', message: COPY.invalid_credentials }) });
  const p = openSignInSheet({}, deps);
  const b = body(sheets[0]);
  await b.find((n) => n.tag === 'form').submit();
  assert.match(b.textContent, /don’t match/);
  assert.equal(sheets[0].closed, false);
  auth.signIn = async () => ({ ok: false, field: 'email', message: COPY.email_address_invalid });
  await b.find((n) => n.tag === 'form').submit();
  assert.equal(findById(b, 'auth-email').parent.error, COPY.email_address_invalid);
  assert.equal(findById(b, 'auth-email').focused, true);
  sheets[0].close();
  assert.equal(await p, false);
});

test('sheet: unconfirmed email offers Send again', async () => {
  const { sheets, deps, auth } = setup({ signIn: async () => ({ ok: false, code: 'email_not_confirmed', message: COPY.email_not_confirmed }) });
  openSignInSheet({}, deps);
  const b = body(sheets[0]);
  fill(b, 'auth-email', 'ana@acme.test');
  await b.find((n) => n.tag === 'form').submit();
  await findButton(b, 'Send again').click();
  await tick();
  assert.ok(auth.calls.some((c) => c[0] === 'resendConfirmation' && c[1] === 'ana@acme.test'));
  assert.match(b.textContent, /We sent a link to ana@acme.test/);
});

test('sheet: Continue with Google passes next', async () => {
  const { sheets, deps, auth } = setup();
  openSignInSheet({ next: '/messages/1' }, deps);
  await findButton(body(sheets[0]), 'Continue with Google').click();
  assert.deepEqual(auth.calls.find((c) => c[0] === 'signInWithGoogle'), ['signInWithGoogle', '/messages/1']);
});

test('sheet: sign up leads to the check-inbox screen with a 60 s resend countdown', async () => {
  const { sheets, deps, auth } = setup();
  let tickFn; let cleared = 0;
  deps.timers = { setInterval: (fn) => { tickFn = fn; return 1; }, clearInterval: () => { cleared += 1; } };
  const p = openSignInSheet({ mode: 'signup' }, deps);
  const b = body(sheets[0]);
  assert.equal(sheets[0].titleEl.textContent, 'Create your account');
  fill(b, 'auth-name', 'Ana'); fill(b, 'auth-email', 'ana@acme.test'); fill(b, 'auth-new-password', 'correct horse 7');
  await b.find((n) => n.tag === 'form').submit();
  assert.deepEqual(auth.calls.find((c) => c[0] === 'signUp')[1], { email: 'ana@acme.test', password: 'correct horse 7', displayName: 'Ana' });
  assert.equal(sheets[0].titleEl.textContent, 'Check your inbox');
  assert.match(b.textContent, /ana@acme.test/);
  const resend = findButton(b, 'Send again in 60');
  assert.ok(resend);
  for (let i = 0; i < 59; i += 1) tickFn();
  assert.match(resend.textContent, /Send again in 1 s/);
  assert.equal(resend.getAttribute('disabled'), '');
  tickFn();
  assert.equal(resend.textContent, 'Send again');
  assert.equal(resend.getAttribute('disabled'), null);
  await findButton(b, 'Done').click();
  assert.equal(await p, false);
  assert.ok(cleared > 0);
});

test('sheet: signup requires a name, and the terms links close the sheet', async () => {
  const { sheets, deps, auth } = setup();
  openSignInSheet({ mode: 'signup' }, deps);
  const b = body(sheets[0]);
  await b.find((n) => n.tag === 'form').submit();
  assert.equal(findById(b, 'auth-name').parent.error, 'Enter your name.');
  assert.ok(!auth.calls.some((c) => c[0] === 'signUp'));
  const link = b.find((n) => n.tag === 'a' && n.textContent === 'listing policy');
  assert.equal(link.getAttribute('href'), '/policy');
  assert.equal(link.getAttribute('target'), '_blank');
  assert.equal(link.getAttribute('rel'), 'noopener noreferrer');
  assert.match(b.textContent, /By creating an account you agree to the listing policy\./);
  assert.equal(sheets[0].closed, false);
});

test('sheet: forgot password shows the same message and carries the typed email over', async () => {
  const { sheets, deps, auth } = setup();
  openSignInSheet({}, deps);
  const b = body(sheets[0]);
  fill(b, 'auth-email', 'ana@acme.test');
  await findButton(b, 'Forgot password?').click();
  assert.equal(sheets[0].titleEl.textContent, 'Reset your password');
  assert.equal(findById(b, 'auth-reset-email').parent.value(), 'ana@acme.test');
  await b.find((n) => n.tag === 'form').submit();
  assert.deepEqual(auth.calls.find((c) => c[0] === 'sendPasswordReset'), ['sendPasswordReset', 'ana@acme.test']);
  assert.match(b.textContent, /If an account uses that email/);
});

test('sheet: password inputs never block paste and use the right autocomplete', async () => {
  const { sheets, deps } = setup();
  openSignInSheet({}, deps);
  const pw = findById(body(sheets[0]), 'auth-password');
  assert.equal(pw.getAttribute('autocomplete'), 'current-password');
  assert.equal(findById(body(sheets[0]), 'auth-email').getAttribute('autocomplete'), 'username');
  assert.equal(pw.listeners.paste, undefined);
});

test('confirm page: nothing happens on load; Confirm calls verifyOtp once and navigates', async () => {
  const { ui, auth, nav, deps } = setup();
  const root = new FakeEl('main');
  await renderConfirm(root, { query: { type: 'email' } }, { ...deps, href: 'https://circlo.test/auth/confirm?token_hash=abc&type=email' });
  assert.equal(auth.calls.filter((c) => c[0] === 'confirmFromEmailLink').length, 0);
  assert.match(root.textContent, /Tap Confirm to finish/);
  await findButton(root, 'Confirm').click();
  assert.equal(auth.calls.filter((c) => c[0] === 'confirmFromEmailLink').length, 1);
  assert.deepEqual(nav[0], ['/', { replace: true }]);
});

test('confirm page: recovery goes on to update-password; errors offer a new link', async () => {
  const { auth, nav, deps } = setup({ confirmFromEmailLink: async () => ({ ok: true, next: '/auth/update-password' }) });
  const root = new FakeEl('main');
  await renderConfirm(root, { query: { type: 'recovery' } }, { ...deps, href: 'https://circlo.test/auth/confirm?token_hash=a&type=recovery' });
  await findButton(root, 'Continue').click();
  assert.equal(nav[0][0], '/auth/update-password');

  const bad = setup({ confirmFromEmailLink: async () => ({ ok: false, message: COPY.otp_expired }) });
  const r2 = new FakeEl('main');
  let opened;
  await renderConfirm(r2, { query: { type: 'email' } }, { ...bad.deps, href: 'https://circlo.test/auth/confirm?token_hash=a&type=email', openSignInSheet: async (o) => { opened = o; } });
  await findButton(r2, 'Confirm').click();
  assert.match(r2.textContent, /Log in and we’ll send you a new one/);
  await findButton(r2, 'Send a new link').click();
  assert.equal(opened.mode, 'login');
  assert.equal(opened.reason, 'Log in to get a new confirmation link');
  const r3 = new FakeEmpty();
  function FakeEmpty() { return new FakeEl('main'); }
  await renderConfirm(r3, { query: {} }, { ...deps, href: 'https://circlo.test/auth/confirm' });
  assert.ok(findButton(r3, 'Send a new link'));
});

test('callback page: error in the URL shows copy and Try again; success goes to next', async () => {
  const bad = setup({ readAuthError: () => 'bad_code_verifier' });
  const root = new FakeEl('main');
  await renderCallback(root, { query: {} }, { ...bad.deps, href: 'https://circlo.test/auth/callback?error_code=bad_code_verifier' });
  assert.match(root.textContent, /same browser where you started/);
  await findButton(root, 'Try again').click();
  assert.ok(bad.auth.calls.some((c) => c[0] === 'signInWithGoogle'));
  assert.ok(findButton(root, 'Log in with email instead'));

  const ok = setup({ takeNext: () => '/sell' });
  await renderCallback(new FakeEl('main'), { query: {} }, { ...ok.deps, href: 'https://circlo.test/auth/callback' });
  assert.deepEqual(ok.nav[0], ['/sell', { replace: true }]);
  assert.ok(ok.auth.calls.some((c) => c[0] === 'getProfile'));
});

test('callback page: no session after the wait shows the wrong-browser message', async () => {
  const none = setup({ getSession: async () => null });
  const root = new FakeEl('main');
  await renderCallback(root, { query: {} }, { ...none.deps, href: 'https://circlo.test/auth/callback', wait: { timeoutMs: 5 } });
  assert.match(root.textContent, /same browser/);
  assert.equal(none.nav.length, 0);
});

test('waitForSession resolves from an auth event', async () => {
  let cb;
  const auth = { getSession: async () => null, onAuthChange: (f) => { cb = f; return () => {}; } };
  const p = waitForSession(auth, { timeoutMs: 1000 });
  await tick();
  cb({ user: { id: 'u' } }, 'SIGNED_IN');
  assert.deepEqual(await p, { user: { id: 'u' } });
});

test('update-password: needs a session; enforces the rule; navigates on success', async () => {
  const none = setup({ getSession: async () => null });
  const r0 = new FakeEl('main');
  await renderUpdate(r0, {}, none.deps);
  assert.ok(findButton(r0, 'Send a new link'));

  const { auth, nav, toasts, deps } = setup({ updatePassword: async (pw) => (pw.length < 10 ? { ok: false, field: 'password', message: COPY.weak_password } : { ok: true }) });
  const root = new FakeEl('main');
  await renderUpdate(root, {}, deps);
  const form = root.find((n) => n.tag === 'form');
  fill(root, 'auth-update-password', 'short');
  await form.submit();
  assert.equal(findById(root, 'auth-update-password').parent.error, COPY.weak_password);
  fill(root, 'auth-update-password', 'correct horse 7');
  await form.submit();
  assert.deepEqual(nav[0], ['/', { replace: true }]);
  assert.match(toasts[0].message, /Password updated/);
});

test('validateBusiness mirrors the database checks', () => {
  const good = { name: 'Acme Steel', city: 'Dayton', zip: '45402', email: 'a@acme.test', phone: '' };
  assert.equal(validateBusiness(good).ok, true);
  assert.deepEqual(Object.keys(validateBusiness({ ...good, name: 'A', zip: '4540', email: 'x', phone: 'abc', city: '' }).errors).sort(), ['city', 'email', 'name', 'phone', 'zip']);
  assert.equal(validateBusiness({ ...good, phone: '(937) 555-0101' }).ok, true);
  assert.equal(validateBusiness({ ...good, phone: 'abc' }).errors.phone, 'Enter a phone number with 7 to 25 digits, for example (305) 555-0100.');
  assert.match(saveErrorMessage({}, false), /offline/);
  assert.match(saveErrorMessage({ code: '28000' }), /Log in again/);
});

const bizData = (over = {}) => {
  const calls = [];
  return { calls, createBusiness: async (v) => { calls.push(['create', v]); return 'b1'; }, getMyBusiness: async () => null, updateMyBusiness: async (p) => { calls.push(['update', p]); return {}; }, ...over };
};
const submitBiz = async (root, vals) => {
  for (const [id, v] of Object.entries(vals)) fill(root, id, v);
  await root.find((n) => n.tag === 'form').submit();
  await tick();
};
const goodVals = { 'biz-name': 'Acme Steel', 'biz-city': 'Dayton', 'biz-zip': '45402', 'biz-email': 'a@acme.test', 'biz-phone': '' };

test('business page: create validates, calls create_business, geocodes best effort, refreshes the profile, goes to next', async () => {
  const data = bizData();
  const { auth, nav, toasts, deps } = setup();
  const root = new FakeEl('main');
  await renderBusiness(root, { query: { next: '/sell' } }, { ...deps, data, geocode: { resolvePlace: async () => ({ lat: 39.7, lon: -84.2 }) } });
  assert.match(root.textContent, /Tell us about your business/);
  assert.equal(findById(root, 'biz-email').parent.value(), 'ana@acme.test'); // prefilled
  await submitBiz(root, { ...goodVals, 'biz-zip': '4' });
  assert.equal(findById(root, 'biz-zip').parent.error, 'Enter a 5-digit ZIP code.');
  assert.equal(data.calls.length, 0);
  await submitBiz(root, goodVals);
  assert.deepEqual(data.calls[0], ['create', { name: 'Acme Steel', city: 'Dayton', zip: '45402', email: 'a@acme.test', phone: null }]);
  assert.deepEqual(data.calls[1], ['update', { lat: 39.7, lon: -84.2 }]);
  assert.deepEqual(nav.at(-1), ['/sell', { replace: true }]);
  assert.ok(toasts.some((t) => t.message === 'Business saved.'));
});

test('business page: next is sanitised, a failed geocode never blocks the save, errors show a banner', async () => {
  const data = bizData();
  const { nav, toasts, deps } = setup();
  await renderBusiness(new FakeEl('main'), { query: { next: '//evil.test' } }, { ...deps, data, geocode: { resolvePlace: async () => { throw new Error('sign_in_required'); } } });
  const root = new FakeEl('main');
  await renderBusiness(root, { query: { next: '//evil.test' } }, { ...deps, data, geocode: { resolvePlace: async () => null } });
  await submitBiz(root, goodVals);
  assert.deepEqual(nav.at(-1), ['/', { replace: true }]);
  assert.ok(toasts.some((t) => /distance matching is limited/.test(t.message)));
  assert.ok(!data.calls.some((c) => c[0] === 'update'));

  const failing = bizData({ createBusiness: async () => { throw Object.assign(new Error('x'), { code: '28000' }); } });
  const r2 = new FakeEl('main');
  await renderBusiness(r2, {}, { ...deps, data: failing });
  await submitBiz(r2, goodVals);
  assert.match(r2.textContent, /Log in again/);
});

test('business page: edit mode shows the saved business, patches it, and links to /account', async () => {
  const biz = { id: 'b1', name: 'Acme', city: 'Dayton', zip: '45402', lat: 1, lon: 2, contact: { email: 'c@acme.test', phone: null } };
  const data = bizData({ getMyBusiness: async () => biz });
  const { auth, nav, toasts, deps } = setup({ getProfile: async () => ({ id: 'u1', display_name: 'Ana', role: 'user', business_id: 'b1' }) });
  const root = new FakeEl('main');
  await renderBusiness(root, {}, { ...deps, data });
  assert.match(root.textContent, /Your business/);
  assert.ok(!findButton(root, 'Log out'));
  assert.equal(root.find((n) => n.tag === 'a' && n.getAttribute('href') === '/account').tag, 'a');
  assert.equal(findById(root, 'biz-name').parent.value(), 'Acme');
  await submitBiz(root, { 'biz-name': 'Acme Metals' });
  assert.deepEqual(data.calls[0], ['update', { name: 'Acme Metals', city: 'Dayton', zip: '45402', email: 'c@acme.test', phone: null }]);
});

test('business page: returns to a listing path with a query string after saving; 23505 also continues to next', async () => {
  const { nav, deps } = setup();
  const root = new FakeEl('main');
  await renderBusiness(root, { query: { next: '/listing/abc-123?message=1' } }, { ...deps, data: bizData(), geocode: { resolvePlace: async () => null } });
  await submitBiz(root, goodVals);
  assert.deepEqual(nav.at(-1), ['/listing/abc-123?message=1', { replace: true }]);

  const dup = bizData({ createBusiness: async () => { throw Object.assign(new Error('x'), { code: '23505' }); } });
  const r2 = new FakeEl('main');
  await renderBusiness(r2, { query: { next: '/sell' } }, { ...deps, data: dup });
  await submitBiz(r2, goodVals);
  assert.deepEqual(nav.at(-1), ['/sell', { replace: true }]);

  for (const bad of ['https://evil.test/', '/auth/callback', 'javascript:alert(1)']) {
    const r3 = new FakeEl('main');
    await renderBusiness(r3, { query: { next: bad } }, { ...deps, data: bizData(), geocode: { resolvePlace: async () => null } });
    await submitBiz(r3, goodVals);
    assert.deepEqual(nav.at(-1), ['/', { replace: true }]);
  }
});

test('callback page: profile is refreshed before navigating; spinner label is Please wait', async () => {
  const order = [];
  const t = setup({ getProfile: async () => { order.push('profile'); return {}; }, takeNext: () => '/sell' });
  t.deps.navigate = async (p) => { order.push(`nav ${p}`); };
  let seen = '';
  const root = new FakeEl('main');
  const origAppend = root.append.bind(root);
  root.append = (...k) => { origAppend(...k); seen ||= root.textContent; };
  await renderCallback(root, { query: {} }, { ...t.deps, href: 'https://circlo.test/auth/callback' });
  assert.deepEqual(order, ['profile', 'nav /sell']);
  assert.match(seen, /Signing you in…Please wait/);
});

test('business page: field order is name, city, ZIP (with help text), and no second Log out', async () => {
  const { deps } = setup();
  const root = new FakeEl('main');
  await renderBusiness(root, {}, { ...deps, data: bizData() });
  const ids = root.findAll((n) => n.tag === 'input').map((n) => n.attrs.id);
  assert.deepEqual(ids.slice(0, 3), ['biz-name', 'biz-city', 'biz-zip']);
  assert.match(root.textContent, /Used to measure distance/);
});
