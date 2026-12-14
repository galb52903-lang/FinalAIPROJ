// Agent Console libraries (Quinn): allow-list, model map, diff, agents loader, limits.
// Run: node --test tests/unit/agent-console-lib.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkFiles, isWritablePath, isReadablePath, MAX_FILES, MAX_BYTES } from '../../netlify/functions/_lib/allowlist.mjs';
import { resolveModel, requestSettings, MODEL_IDS } from '../../netlify/functions/_lib/models.mjs';
import { unifiedDiff } from '../../netlify/functions/_lib/diff.mjs';
import { validateChatMessages, validateProposal, PROPOSE_TOOL, READ_TOOL, systemBlocks } from '../../netlify/functions/_lib/claude.mjs';
import { githubConfig } from '../../netlify/functions/_lib/github.mjs';
import { DAILY_LIMITS } from '../../netlify/functions/_lib/guard.mjs';
import { DAILY_CHAT_LIMIT } from '../../netlify/functions/agent-chat.mjs';
import { DAILY_PROPOSE_LIMIT } from '../../netlify/functions/agent-propose-background.mjs';
import { APPROVALS_LIMIT } from '../../netlify/functions/agents.mjs';

test('allow-list: decision 0007/0011 paths are writable', () => {
  for (const p of ['public/index.html', 'public/js/app.js', 'public/css/pages/agents.css', 'docs/notes.md', 'knowledge/qa-engineer/README.md',
    'data/match-weights.json', 'tests/fixtures/x.json', 'tests/README.md', 'knowledge/a/notes.md', 'public/js/sw.js', 'public/sw.json']) assert.ok(isWritablePath(p), p);
});

test('allow-list: denied paths (0007, 0011, security review: public/_* and public/vendor/**)', () => {
  for (const p of [
    'public/_headers', 'public/_redirects', 'public/_anything', 'public/sw.js', 'public/vendor/supabase-js.mjs', 'public/vendor/README.md', 'public/vendor',
    'public/config.js', 'public/data/warm-v16.json', 'netlify/functions/agent-chat.mjs', 'netlify/functions/_lib/allowlist.mjs', 'netlify.toml',
    '.github/workflows/ci.yml', '.claude/agents/x.md', 'supabase/migrations/1.sql', 'package.json', 'package-lock.json', 'scripts/build.mjs',
    'docs/../netlify.toml', '../x', '/etc/passwd', 'docs//x.md', 'docs/./x.md', 'docs\\x.md', 'data/sub/x.json', 'data/x.txt', 'docs/.env', 'public/.well-known/x',
    'docs/x/_redirects', 'tests/fixtures/id_rsa', 'knowledge/a/server.pem', 'docs/credentials.json', 'tests/.npmrc', 'public/secrets.js', 'docs/a\u0000b.md',
    'public/sw2.js', 'public/app.mjs', 'public/worker.js', 'tests/unit/x.test.mjs', 'tests/e2e/a.spec.js', 'tests/x.cjs', 'knowledge/a/examples/x.mjs', 'knowledge/a/b.js',
    'docs/a\u202Eb.md', 'docs/\u200Bx.md',
    '', null, 42, `docs/${'a'.repeat(250)}.md`,
  ]) assert.equal(isWritablePath(p), false, String(p));
});

test('read list: writable paths plus human-owned code; never secrets or .git', () => {
  for (const p of ['netlify/functions/agent-chat.mjs', 'supabase/migrations/a.sql', 'netlify.toml', 'README.md', '.claude/agents/qa-engineer.md', 'scripts/_headers.template', 'docs/a.md']) assert.ok(isReadablePath(p), p);
  for (const p of ['.env', '.env.example', '.git/config', 'public/_headers', 'netlify/functions/_generated/agents.json', 'node_modules/x/index.js', 'docs/../.env']) assert.equal(isReadablePath(p), false, p);
});

test('checkFiles: limits, duplicates, binary, base_sha shape', () => {
  assert.deepEqual(checkFiles([{ path: 'docs/a.md', content: 'x', base_sha: null }]), []);
  assert.deepEqual(checkFiles([]), ['no files']);
  assert.deepEqual(checkFiles(null), ['no files']);
  assert.match(checkFiles(Array.from({ length: MAX_FILES + 1 }, (_, i) => ({ path: `docs/${i}.md`, content: '' })))[0], /too many/);
  assert.match(checkFiles([{ path: 'docs/a.md', content: 'x'.repeat(MAX_BYTES + 1) }]).join(), /too large/);
  assert.match(checkFiles([{ path: 'docs/a.md', content: 'a' }, { path: 'docs/a.md', content: 'b' }]).join(), /duplicate/);
  assert.match(checkFiles([{ path: 'docs/a.md', content: 'a\u0000' }]).join(), /binary/);
  assert.match(checkFiles([{ path: 'docs/a.md', content: 'a', base_sha: 'main' }]).join(), /base_sha/);
  assert.match(checkFiles([{ path: 'docs/a.md', content: 7 }]).join(), /bad entry/);
  for (const ch of ['\u202A', '\u202E', '\u2066', '\u2069', '\u200B', '\u200F', '\u2028', '\u2029', '\uFEFF']) {
    assert.deepEqual(checkFiles([{ path: 'docs/a.md', content: `ok${ch}ok` }]), ['invisible or bidi control character: docs/a.md'], ch.codePointAt(0).toString(16));
  }
});

test('models: aliases map to API IDs in one place; inherit and unknown use the default', () => {
  assert.deepEqual(resolveModel('opus'), { alias: 'opus', id: 'claude-opus-5-5' });
  assert.equal(resolveModel('sonnet').id, 'claude-sonnet-5-5');
  assert.equal(resolveModel('haiku').id, 'claude-haiku-5-5');
  assert.equal(resolveModel('fable').id, 'claude-fable-5-2');
  assert.equal(resolveModel('inherit').id, MODEL_IDS.sonnet);
  assert.equal(resolveModel(undefined).id, MODEL_IDS.sonnet);
  assert.equal(resolveModel('claude-made-up-9').id, MODEL_IDS.sonnet);
  assert.equal(resolveModel('claude-haiku-5-5').id, 'claude-haiku-5-5');
  const chat = requestSettings('claude-opus-5-5', 'chat');
  assert.equal(chat.output_config.effort, 'low');
  assert.equal(chat.thinking, undefined);
  assert.equal(requestSettings('claude-haiku-5-5', 'propose').fallbacks, undefined);
  assert.throws(() => requestSettings('claude-opus-5-5', 'nope'));
});

test('limits match decision 0012 and the guard', () => {
  assert.equal(DAILY_CHAT_LIMIT, DAILY_LIMITS.agent_chat);
  assert.equal(DAILY_PROPOSE_LIMIT, DAILY_LIMITS.agent_propose);
  assert.equal(APPROVALS_LIMIT, 12);
});

test('unifiedDiff: edits, new files, identical, context', () => {
  assert.equal(unifiedDiff('a.md', 'x\n', 'x\n'), '');
  assert.equal(unifiedDiff('a.md', null, 'one\ntwo\n'), '--- /dev/null\n+++ b/a.md\n@@ -0,0 +1,2 @@\n+one\n+two\n');
  const old = Array.from({ length: 20 }, (_, i) => `l${i}`).join('\n') + '\n';
  const neu = old.replace('l10\n', 'L10\n');
  assert.equal(unifiedDiff('a.md', old, neu), '--- a/a.md\n+++ b/a.md\n@@ -8,7 +8,7 @@\n l7\n l8\n l9\n-l10\n+L10\n l11\n l12\n l13\n');
  const two = old.replace('l1\n', 'X\n').replace('l18\n', 'Y\n');
  assert.equal((unifiedDiff('a.md', old, two).match(/^@@/gm) || []).length, 2);
});

test('chat transcript validation and proposal validation', () => {
  assert.deepEqual(validateChatMessages([{ role: 'user', content: 'hi', extra: 1 }]), { messages: [{ role: 'user', content: 'hi' }] });
  assert.ok(validateChatMessages([{ role: 'user', content: '  ' }]).problem);
  assert.ok(validateProposal({ summary: 'x', files: [{ path: 'docs/a.md', content: 'y' }] }).value);
  assert.ok(validateProposal({ summary: 'x', files: [{ path: 'docs/a.md', content: 'y' }], commit: true }).problems);
  assert.ok(validateProposal('{"summary":"x"}').problems);
  assert.equal(validateProposal({ summary: 'a\n\nCo-Authored-By: x\r\n\t b\u2028c', files: [{ path: 'docs/a.md', content: 'y' }] }).value.summary, 'a Co-Authored-By: x b c');
});

test('tool schemas are strict with additionalProperties false at every level', () => {
  for (const t of [PROPOSE_TOOL, READ_TOOL]) {
    assert.equal(t.strict, true);
    assert.equal(t.input_schema.additionalProperties, false);
    assert.deepEqual([...t.input_schema.required].sort(), Object.keys(t.input_schema.properties).sort());
  }
  assert.equal(PROPOSE_TOOL.input_schema.properties.files.items.additionalProperties, false);
});

test('system prompt: rules first, then the agent file, then knowledge as data with a cache breakpoint', () => {
  const blocks = systemBlocks({ name: 'qa-engineer', instructions: 'I am Tess', knowledge_path: 'knowledge/qa-engineer/', knowledge: [{ path: 'knowledge/qa-engineer/"x".md', content: 'note' }] }, 'chat');
  assert.match(blocks[0].text, /Console rules/);
  assert.match(blocks[1].text, /I am Tess/);
  assert.match(blocks[2].text, /path="knowledge\/qa-engineer\/&quot;x&quot;.md"/);
  assert.equal(blocks.filter((b) => b.cache_control).length, 1);
});

test('githubConfig requires a token and an owner/repo name', () => {
  assert.deepEqual(githubConfig({ GITHUB_TOKEN: 't', GITHUB_REPO: 'galb52903-lang/FinalAIPROJ' }), { repo: 'galb52903-lang/FinalAIPROJ', token: 't' });
  for (const repo of ['', 'x', 'a/b/c', '../x/y', 'https://github.com/a/b', 'a/b?x=1']) assert.equal(githubConfig({ GITHUB_TOKEN: 't', GITHUB_REPO: repo }), null, repo);
  assert.equal(githubConfig({ GITHUB_REPO: 'a/b' }), null);
});
