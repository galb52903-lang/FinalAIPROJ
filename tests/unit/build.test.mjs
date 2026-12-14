import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, checkEnv, renderHeaders, BuildError } from '../../scripts/build.mjs';

const GOOD = { SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test123', BUILD_ID: 'b1' };
const quiet = () => {};

async function tmpRoot({ template = true } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'circlo-build-'));
  await mkdir(path.join(root, 'scripts'));
  await mkdir(path.join(root, 'data'));
  await writeFile(path.join(root, 'data', 'a.json'), '{"a":1}');
  await writeFile(path.join(root, 'data', 'note.txt'), 'x');
  if (template) await writeFile(path.join(root, 'scripts', '_headers.template'), "/*\n  Content-Security-Policy: connect-src 'self' __SUPABASE_ORIGIN__\n");
  return root;
}

test('writes config.js with the three exports', async () => {
  const root = await tmpRoot();
  await build({ env: GOOD, root, log: quiet });
  const text = await readFile(path.join(root, 'public/config.js'), 'utf8');
  assert.match(text, /export const SUPABASE_URL = "https:\/\/abcdefghijklmnop\.supabase\.co";/);
  assert.match(text, /export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test123";/);
  assert.match(text, /export const BUILD_ID = "b1";/);
  await rm(root, { recursive: true });
});

test('config.js never contains other env values', async () => {
  const root = await tmpRoot();
  await build({ env: { ...GOOD, ANTHROPIC_API_KEY: 'sk-ant-SECRET', GITHUB_TOKEN: 'ghp_SECRET' }, root, log: quiet });
  const text = await readFile(path.join(root, 'public/config.js'), 'utf8');
  assert.doesNotMatch(text, /SECRET|ANTHROPIC|GITHUB/);
  await rm(root, { recursive: true });
});

test('replaces the Supabase origin in the headers template and copies data json only', async () => {
  const root = await tmpRoot();
  await build({ env: GOOD, root, log: quiet });
  const h = await readFile(path.join(root, 'public/_headers'), 'utf8');
  assert.match(h, /connect-src 'self' https:\/\/abcdefghijklmnop\.supabase\.co/);
  assert.doesNotMatch(h, /__SUPABASE_ORIGIN__/);
  assert.equal(await readFile(path.join(root, 'public/data/a.json'), 'utf8'), '{"a":1}');
  assert.equal(existsSync(path.join(root, 'public/data/note.txt')), false);
  await rm(root, { recursive: true });
});

test('missing template fails closed, locally too', async () => {
  const root = await tmpRoot({ template: false });
  await assert.rejects(build({ env: GOOD, root, log: quiet }), BuildError);
  assert.equal(existsSync(path.join(root, 'public/config.js')), false);
  await rm(root, { recursive: true });
});

test('refuses a legacy eyJ key', () => {
  assert.throws(() => checkEnv({ ...GOOD, SUPABASE_PUBLISHABLE_KEY: 'eyJhbGciOiJIUzI1NiJ9.x.y' }), /legacy/);
});

test('refuses an sb_secret_ value under any variable name, without printing it', () => {
  assert.throws(() => checkEnv({ ...GOOD, MY_KEY: 'sb_secret_abc123' }), (e) => e.message.includes('MY_KEY') && !e.message.includes('abc123'));
});

test('config.js values are JSON-escaped', async () => {
  const root = await tmpRoot();
  await assert.rejects(build({ env: { ...GOOD, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_a";alert(1)//' }, root, log: quiet }));
  const { renderConfig } = await import('../../scripts/build.mjs');
  assert.match(renderConfig({ url: 'u', key: 'a"b', buildId: 'x' }), /"a\\"b"/);
  await rm(root, { recursive: true });
});

test('renderHeaders accepts one exact origin only', () => {
  const t = "connect-src 'self' __SUPABASE_ORIGIN__; img-src __SUPABASE_ORIGIN__";
  assert.equal(renderHeaders(t, 'https://abcdefghijklmnop.supabase.co'), "connect-src 'self' https://abcdefghijklmnop.supabase.co; img-src https://abcdefghijklmnop.supabase.co");
  for (const bad of ['https://*.supabase.co', 'http://abcdefghijklmnop.supabase.co', 'https://abcdefghijklmnop.supabase.co/', 'https://abcdefghijklmnop.supabase.co:443',
    'https://abcdefghijklmnop.supabase.co; script-src *', 'https://ABCDEFGHIJKLMNOP.supabase.co', 'https://abc.supabase.co', 'https://a.b.supabase.co', "https://abcdefghijklmnop.supabase.co 'unsafe-inline'", '', undefined, null]) {
    assert.throws(() => renderHeaders(t, bad), BuildError, String(bad));
  }
  assert.throws(() => renderHeaders('no placeholder', 'https://abcdefghijklmnop.supabase.co'), BuildError);
});

test('importing build.mjs runs nothing', async () => {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, ['-e', "import('./scripts/build.mjs').then(()=>console.log('imported'))"], { encoding: 'utf8', env: {}, cwd: path.resolve(import.meta.dirname, '../..') });
  assert.equal(r.stdout.trim(), 'imported');
});

test('refuses a key that is not publishable', () => {
  for (const key of ['sb_secret_abc', 'eyJhbGciOi...', '']) {
    assert.throws(() => checkEnv({ ...GOOD, SUPABASE_PUBLISHABLE_KEY: key }), BuildError);
  }
});

test('refuses any Supabase secret-key variable', () => {
  for (const name of ['SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SERVICE_ROLE_KEY', 'supabase_secret_x']) {
    assert.throws(() => checkEnv({ ...GOOD, [name]: 'x' }), (e) => e instanceof BuildError && e.message.includes(name) && !e.message.includes('"x"'));
  }
});

test('requires an https Supabase project URL', () => {
  assert.throws(() => checkEnv({ ...GOOD, SUPABASE_URL: '' }), /SUPABASE_URL/);
  assert.throws(() => checkEnv({ ...GOOD, SUPABASE_URL: 'http://abcd.supabase.co' }), /https/);
  assert.throws(() => checkEnv({ ...GOOD, SUPABASE_URL: 'not a url' }), /https/);
  assert.throws(() => checkEnv({ ...GOOD, SUPABASE_URL: 'http://localhost:54321' }), /https/);
});

test('a failed check writes nothing', async () => {
  const root = await tmpRoot();
  await assert.rejects(build({ env: { ...GOOD, SUPABASE_SERVICE_ROLE_KEY: 'x' }, root, log: quiet }));
  assert.equal(existsSync(path.join(root, 'public')), false);
  await rm(root, { recursive: true });
});

test('sanitizes BUILD_ID', () => {
  assert.equal(checkEnv({ ...GOOD, BUILD_ID: 'a"; evil()//' }).buildId, 'aevil');
});

test('missing Supabase settings build in setup mode instead of failing', async () => {
  const { setupModeConfig, renderSetupHeaders } = await import('../../scripts/build.mjs');
  const cfg = setupModeConfig({});
  assert.equal(cfg.setup, true);
  assert.equal(cfg.key, '');
  assert.equal(setupModeConfig({ SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' }), null);
  assert.equal(setupModeConfig({ SUPABASE_SERVICE_ROLE_KEY: 'x' }), null);
  assert.equal(setupModeConfig({ OTHER: 'sb_secret_abc' }), null);
  const h = renderSetupHeaders("connect-src 'self' __SUPABASE_ORIGIN__; img-src 'self' __SUPABASE_ORIGIN__");
  assert.equal(h, "connect-src 'self'; img-src 'self'");
});
