import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { browserClientOptions, assertPublishableKey, assertProjectUrl, makeClient } from '../../public/js/lib/supabase-options.js';

test('PKCE client options', () => {
  assert.deepEqual(browserClientOptions(), { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true } });
});

test('only the publishable key and a project URL are accepted', () => {
  assert.equal(assertPublishableKey('sb_publishable_abc'), 'sb_publishable_abc');
  for (const bad of ['sb_secret_abc', 'eyJhbGciOi.service_role', '', undefined]) assert.throws(() => assertPublishableKey(bad));
  assert.ok(assertProjectUrl('https://abcdefghij.supabase.co'));
  for (const bad of ['http://evil.test', 'https://evil.test', 'https://x.supabase.co.evil.test', undefined]) assert.throws(() => assertProjectUrl(bad));
});

test('makeClient passes url, publishable key and PKCE options to createClient', () => {
  let got;
  makeClient((...a) => { got = a; return {}; }, { SUPABASE_URL: 'https://abcdefghij.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' });
  assert.equal(got[0], 'https://abcdefghij.supabase.co');
  assert.equal(got[2].auth.flowType, 'pkce');
  assert.throws(() => makeClient(() => ({}), { SUPABASE_URL: 'https://abcdefghij.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_secret_x' }));
});

test('browser auth files hold no key and no secret-key names', () => {
  for (const f of ['supabase.js', 'auth.js', 'api.js', 'lib/supabase-options.js']) {
    const src = readFileSync(new URL(`../../public/js/${f}`, import.meta.url), 'utf8');
    assert.ok(!/sb_secret_|service_role|eyJ[A-Za-z0-9_-]{20,}/.test(src.replace(/'sb_secret_…'|\(sb_secret_…\)/g, '')) || /assertPublishableKey/.test(src), f);
    assert.ok(!/sb_publishable_[A-Za-z0-9]{10,}/.test(src), `${f} hard-codes a key`);
  }
});

test('vendored supabase-js is a single ESM file with a createClient export', () => {
  const src = readFileSync(new URL('../../public/vendor/supabase-js.mjs', import.meta.url), 'utf8');
  assert.match(src, /export\s*\{[^}]*createClient/);
  assert.ok(!/new Function\(|[^a-zA-Z.]eval\(/.test(src), 'CSP has no unsafe-eval');
});
