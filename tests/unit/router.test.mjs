// Pure router helpers (public/js/router.js) and the route table (public/js/routes.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { compileRoutes, matchRoute, parseQuery, normalizePath, safeNext, gateFor, linkTarget, titleFor, businessRedirect } from '../../public/js/router.js';
import { routes } from '../../public/js/routes.js';

const compiled = compileRoutes(routes);
const at = (p) => matchRoute(compiled, p);

test('every planned path resolves to its page module', () => {
  const expected = {
    '/': 'browse', '/listing/abc': 'listing', '/sell': 'sell', '/sell/abc': 'sell', '/my-listings': 'my-listings',
    '/needs': 'needs', '/needs/n1': 'need-matches', '/messages': 'messages', '/messages/c1': 'conversation',
    '/business': 'business', '/account': 'account', '/review': 'review', '/agents': 'agents', '/how-it-works': 'how-it-works',
    '/resources': 'resources', '/policy': 'policy', '/auth/confirm': 'auth-confirm', '/auth/callback': 'auth-callback',
    '/auth/update-password': 'auth-update-password',
  };
  for (const [path, page] of Object.entries(expected)) {
    const m = at(path);
    assert.ok(m, path);
    assert.match(m.route.load.toString(), new RegExp(`pages/${page}\\.js`), path);
  }
});

test('params are decoded; trailing slashes and doubled slashes are normalised', () => {
  assert.deepEqual(at('/listing/a%20b').params, { id: 'a b' });
  assert.equal(at('/listing/x/').params.id, 'x');
  assert.equal(normalizePath('//sell//'), '/sell');
  assert.equal(at('/listing/%E0%A4%A').params.id, '%E0%A4%A'); // bad escape is kept, not thrown
});

test('unknown paths hit the catch-all, even if it is listed first', () => {
  assert.equal(at('/nope').route.path, '*');
  assert.equal(at('/listing').route.path, '*');           // needs an id
  assert.equal(at('/listing/a/b').route.path, '*');
  const shuffled = compileRoutes([routes.at(-1), ...routes.slice(0, -1)]);
  assert.equal(matchRoute(shuffled, '/sell').route.path, '/sell');
});

test('parseQuery', () => {
  assert.deepEqual(parseQuery('?next=%2Fsell&a=1'), { next: '/sell', a: '1' });
  assert.deepEqual(parseQuery(''), {});
});

test('safeNext only allows same-site paths', () => {
  assert.equal(safeNext('/sell?x=1'), '/sell?x=1');
  for (const bad of ['//evil.test', 'https://evil.test', '/\\evil', 'javascript:alert(1)', undefined, '/a\nb']) {
    assert.equal(safeNext(bad), '/', String(bad));
  }
});

test('gateFor covers each auth level', () => {
  const sess = { user: {} };
  const R = (auth) => ({ auth });
  assert.equal(gateFor(R('none'), {}), 'ok');
  assert.equal(gateFor(R('user'), {}), 'sign_in');
  assert.equal(gateFor(R('user'), { session: sess }), 'ok');
  assert.equal(gateFor(R('business'), { session: sess, profile: { business_id: null } }), 'need_business');
  assert.equal(gateFor(R('business'), { session: sess, profile: { business_id: 'b' } }), 'ok');
  assert.equal(gateFor(R('super_admin'), { session: sess, profile: { role: 'member' } }), 'forbidden');
  assert.equal(gateFor(R('super_admin'), { session: sess, profile: { role: 'super_admin' } }), 'ok');
  assert.equal(gateFor(R('super_admin'), {}), 'sign_in');
});

test('route auth levels match the plan', () => {
  const auth = Object.fromEntries(routes.map((r) => [r.path, r.auth]));
  assert.equal(auth['/'], 'none');
  assert.equal(auth['/sell'], 'business');
  assert.equal(auth['/business'], 'user');
  assert.equal(auth['/account'], 'user');
  assert.equal(auth['/agents'], 'super_admin');
  assert.equal(auth['/review'], 'super_admin');
  assert.equal(auth['/how-it-works'], 'none');
  assert.equal(auth['/auth/callback'], 'none');
});

test('linkTarget leaves API, function, file and cross-origin links to the browser', () => {
  const origin = 'https://circlo.test';
  assert.equal(linkTarget('/sell?a=1#x', origin), '/sell?a=1#x');
  assert.equal(linkTarget('listing/5', origin, '/'), '/listing/5');
  assert.equal(linkTarget('https://circlo.test/resources', origin), '/resources');
  assert.equal(linkTarget('https://other.test/sell', origin), null);
  assert.equal(linkTarget('/api/agents', origin), null);
  assert.equal(linkTarget('/.netlify/functions/x', origin), null);
  assert.equal(linkTarget('/manifest.webmanifest', origin), null);
  assert.equal(linkTarget('/offline.html', origin), null);
  assert.equal(linkTarget('mailto:a@b.test', origin), null);
});

test('titles', () => {
  assert.equal(titleFor('Browse'), 'Browse · Circlo');
  assert.equal(titleFor(''), 'Circlo');
});

test('no-business redirect percent-encodes next, and next survives the round trip', () => {
  const url = businessRedirect('/sell/abc', '?a=1&b=x y#z');
  assert.equal(url, '/business?next=' + encodeURIComponent('/sell/abc?a=1&b=x y#z'));
  assert.ok(!url.slice('/business?next='.length).match(/[?&# ]/), 'no raw ? & # or space in the value');
  const q = parseQuery(url.slice(url.indexOf('?')));
  assert.deepEqual(Object.keys(q), ['next']);
  assert.equal(q.next, '/sell/abc?a=1&b=x y#z');
  assert.equal(safeNext(q.next), q.next);
  // an attacker-shaped path cannot become an off-site redirect
  assert.equal(safeNext(parseQuery(businessRedirect('//evil.test', '').slice(9)).next), '/');
});

test('a signed-in user with no business can reach /business and /account (no redirect loop)', () => {
  const ctx = { session: { user: {} }, profile: { business_id: null, role: 'member' } };
  for (const path of ['/business', '/account']) {
    const m = at(path);
    assert.equal(m.route.auth, 'user', path);
    assert.equal(gateFor(m.route, ctx), 'ok', path);
  }
  assert.equal(gateFor(at('/sell').route, ctx), 'need_business');   // and /sell is what gets redirected
});

test('linkTarget rejects a same-origin path that starts with //', () => {
  const origin = 'https://circlo.test';
  assert.equal(linkTarget('https://circlo.test//evil.test/x', origin), null);
  assert.equal(linkTarget('//evil.test/x', origin), null);
  assert.equal(linkTarget('/sell//x', origin), '/sell//x');   // only a leading // is dangerous
});

test('safeNext rejects // and dot segments anywhere', () => {
  for (const bad of ['/a//b', '/sell?u=http://x', '/../etc', '/a/../b', '/a/./b', '/a/..', '/.', '/./x', '/a/..?x=1']) {
    assert.equal(safeNext(bad), '/', bad);
  }
  for (const ok of ['/sell', '/listing/a.b', '/listing/1..2', '/sell?x=1&y=a.b', '/business?next=%2Fsell']) {
    assert.equal(safeNext(ok), ok, ok);
  }
});
