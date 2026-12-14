import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, checkEnv, BuildError } from '../../scripts/build.mjs';

const GOOD = { SUPABASE_URL: 'https://abcd.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test123', BUILD_ID: 'b1' };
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
  assert.match(text, /export const SUPABASE_URL = "https:\/\/abcd\.supabase\.co";/);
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
  assert.match(h, /connect-src 'self' https:\/\/abcd\.supabase\.co/);
  assert.doesNotMatch(h, /__SUPABASE_ORIGIN__/);
  assert.equal(await readFile(path.join(root, 'public/data/a.json'), 'utf8'), '{"a":1}');
  assert.equal(existsSync(path.join(root, 'public/data/note.txt')), false);
  await rm(root, { recursive: true });
});

test('missing template is a warning locally and an error on Netlify', async () => {
  const root = await tmpRoot({ template: false });
  await build({ env: GOOD, root, log: quiet });
  assert.equal(existsSync(path.join(root, 'public/_headers')), false);
  await assert.rejects(build({ env: { ...GOOD, NETLIFY: 'true' }, root, log: quiet }), BuildError);
  await rm(root, { recursive: true });
});

test('refuses a key that is not publishable', () => {
  for (const key of ['sb_secret_abc', 'eyJhbGciOi...', '']) {
    assert.throws(() => checkEnv({ ...GOOD, SUPABASE_PUBLISHABLE_KEY: key }), /sb_publishable_/);
  }
});

test('refuses any Supabase secret-key variable', () => {
  for (const name of ['SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SERVICE_ROLE_KEY', 'supabase_secret_x']) {
    assert.throws(() => checkEnv({ ...GOOD, [name]: 'x' }), (e) => e instanceof BuildError && e.message.includes(name) && !e.message.includes('"x"'));
  }
});

test('requires an https SUPABASE_URL (http only for localhost)', () => {
  assert.throws(() => checkEnv({ ...GOOD, SUPABASE_URL: '' }), /SUPABASE_URL/);
  assert.throws(() => checkEnv({ ...GOOD, SUPABASE_URL: 'http://abcd.supabase.co' }), /https/);
  assert.throws(() => checkEnv({ ...GOOD, SUPABASE_URL: 'not a url' }), /https/);
  assert.equal(checkEnv({ ...GOOD, SUPABASE_URL: 'http://localhost:54321' }).origin, 'http://localhost:54321');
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
