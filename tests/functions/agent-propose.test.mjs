// agent-propose-background (Quinn). Claude, GitHub and Supabase are faked.
// Run: node --test tests/functions/agent-propose.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHandler } from '../../netlify/functions/agent-propose-background.mjs';
import { makeGitHub } from '../../netlify/functions/_lib/github.mjs';
import { makeRequest, readResponse, expectError } from '../helpers/fake-request.mjs';
import { ADMIN, USER, PID, SHA, GH_ENV, fakeClaude, fakeDb, fakeGitHub, fakeGuard, fakeLoader } from './agent-fakes.mjs';

const toolMsg = (name, input, id = 'tu1') => ({ stop_reason: 'tool_use', content: [{ type: 'text', text: 'ok' }, { type: 'tool_use', id, name, input }] });
const goodProposal = { summary: 'Fix the docs typo.', files: [{ path: 'docs/notes.md', content: '# Notes\nfixed\n' }] };

function setup({ status = 'queued', script = [toolMsg('propose_changes', goodProposal)], env = GH_ENV, usage = {}, gh = {}, failWith, agent = 'agent-console-engineer' } = {}) {
  const saves = [];
  const counts = { agent_propose: usage.agent_propose ?? 0 };
  const db = fakeDb({
    rows: [{ id: PID, agent, request: 'Fix the typo in docs/notes.md', status }],
    rpc: {
      bump_ai_usage: ({ p_kind }) => (counts[p_kind] = (counts[p_kind] ?? 0) + 1),
      save_agent_proposal_result: (args, d) => {
        const row = d.rows[0];
        if (!['queued', 'running'].includes(row.status)) throw Object.assign(new Error('proposal is not open'), { code: 'P0002' });
        saves.push(args);
        row.status = args.p_status;
      },
    },
  });
  const github = fakeGitHub({ files: { 'docs/notes.md': { sha: SHA('e'), content: '# Notes\ntypo\n' }, 'netlify/functions/agent-chat.mjs': { sha: SHA('f'), content: 'code' }, '.env': { sha: SHA('1'), content: 'X=1' } }, ...gh });
  const fc = fakeClaude(script, { failWith });
  const h = makeHandler({
    guard: fakeGuard(db), loader: fakeLoader(), claude: fc.claude, env,
    github: (conf) => makeGitHub({ ...conf, fetchImpl: github.fetchImpl }), log: { error() {} },
  });
  return { h, db, saves, fc, github, counts };
}
const post = (token = ADMIN, body = { proposal_id: PID }) => makeRequest('/api/agent-propose', { token, body });

test('401 without token, 403 for a non-admin, 503 kill switch; nothing saved', async () => {
  const s = setup();
  await expectError(await s.h(post(null)), 401, 'unauthenticated');
  await expectError(await s.h(post(USER)), 403, 'forbidden');
  const off = setup();
  const h = makeHandler({ guard: fakeGuard(off.db, { env: { AGENTS_ENABLED: 'false' } }), loader: fakeLoader(), claude: off.fc.claude, github: () => null, env: GH_ENV });
  await expectError(await h(post()), 503, 'unavailable');
  assert.equal(s.saves.length + off.saves.length, 0);
});

test('400 for a bad id, 404 for an unknown proposal', async () => {
  await expectError(await setup().h(post(ADMIN, { proposal_id: 'x' })), 400, 'bad_request');
  await expectError(await setup().h(post(ADMIN, { proposal_id: '99999999-2222-4333-8444-555555555555' })), 404, 'not_found');
});

test('happy path: running -> ready with a server-made diff and base_sha; counted once', async () => {
  const s = setup();
  const { status } = await readResponse(await s.h(post()));
  assert.equal(status, 200);
  assert.deepEqual(s.saves.map((x) => x.p_status), ['running', 'ready']);
  const ready = s.saves[1];
  assert.deepEqual(ready.p_files, [{ path: 'docs/notes.md', content: '# Notes\nfixed\n', base_sha: SHA('e') }]);
  assert.match(ready.p_diff, /^Summary: Fix the docs typo\./);
  assert.ok(ready.p_diff.includes('--- a/docs/notes.md\n+++ b/docs/notes.md\n@@ -1,2 +1,2 @@\n # Notes\n-typo\n+fixed\n'), ready.p_diff);
  assert.equal(s.counts.agent_propose, 1);
  // The tool list, effort and model come from the agent and models.mjs.
  const p = s.fc.requests[0].params;
  assert.equal(p.model, 'claude-opus-5-5');
  assert.equal(p.output_config.effort, 'high');
  assert.deepEqual(p.tools.map((t) => t.name), ['read_file', 'propose_changes']);
  assert.ok(p.tools.every((t) => t.strict === true && t.input_schema.additionalProperties === false));
  assert.equal(p.tool_choice, undefined, 'forced tool_choice is a 400 on Opus 5.5');
  assert.match(p.messages[0].content, /docs\/notes.md/);
  assert.doesNotMatch(p.messages[0].content, /\.env/, 'secret-looking files are not even listed');
  // No GitHub writes during a proposal.
  assert.ok(s.github.calls.every((c) => c.method === 'GET'));
});

test('idempotent: a retry of a finished proposal does nothing; a retry of a running one is not counted again', async () => {
  const done = setup({ status: 'ready' });
  await done.h(post());
  assert.equal(done.saves.length, 0);
  assert.equal(done.fc.requests.length, 0);
  const running = setup({ status: 'running' });
  await running.h(post());
  assert.equal(running.counts.agent_propose, 0);
  assert.deepEqual(running.saves.map((x) => x.p_status), ['ready']);
});

test('over 10 proposals a day -> failed, no Claude call', async () => {
  const s = setup({ usage: { agent_propose: 10 } });
  await s.h(post());
  assert.deepEqual(s.saves.map((x) => x.p_status), ['failed']);
  assert.match(s.saves[0].p_error, /limit of 10/);
  assert.equal(s.fc.requests.length, 0);
});

test('read_file: allowed reads return content; function code is readable, .env is not; all results in one message', async () => {
  const both = { stop_reason: 'tool_use', content: [
    { type: 'tool_use', id: 'r1', name: 'read_file', input: { path: 'docs/notes.md' } },
    { type: 'tool_use', id: 'r2', name: 'read_file', input: { path: '.env' } },
    { type: 'tool_use', id: 'r3', name: 'read_file', input: { path: '../etc/passwd' } },
  ] };
  const s = setup({ script: [both, toolMsg('propose_changes', goodProposal, 'p1')] });
  await s.h(post());
  const second = s.fc.requests[1].params.messages;
  const results = second.at(-1).content;
  assert.equal(second.at(-1).role, 'user');
  assert.deepEqual(results.map((r) => [r.tool_use_id, Boolean(r.is_error)]), [['r1', false], ['r2', true], ['r3', true]]);
  assert.equal(results[0].content, '# Notes\ntypo\n');
  assert.ok(!JSON.stringify(results).includes('X=1'));
  assert.equal(s.saves.at(-1).p_status, 'ready');
});

test('paths outside the allow-list are rejected back to the model, then the proposal fails', async () => {
  const bad = (p, id) => toolMsg('propose_changes', { summary: 's', files: [{ path: p, content: 'x' }] }, id);
  const s = setup({ script: [bad('netlify/functions/agent-chat.mjs', 'a'), bad('public/_redirects', 'b'), bad('public/vendor/supabase-js.mjs', 'c')] });
  await s.h(post());
  assert.equal(s.fc.requests.length, 3);
  const firstResult = s.fc.requests[1].params.messages.at(-1).content[0];
  assert.equal(firstResult.is_error, true);
  assert.match(firstResult.content, /path not allowed: netlify\/functions\/agent-chat.mjs/);
  assert.equal(s.saves.at(-1).p_status, 'failed');
  assert.match(s.saves.at(-1).p_error, /public\/vendor/);
});

test('model output that breaks the schema is rejected (extra fields, missing summary, too many files)', async () => {
  for (const input of [
    { summary: 's', files: [{ path: 'docs/a.md', content: 'x', mode: '100755' }] },
    { files: [{ path: 'docs/a.md', content: 'x' }] },
    { summary: 's', files: Array.from({ length: 11 }, (_, i) => ({ path: `docs/${i}.md`, content: '' })) },
    { summary: 's', files: [{ path: 'docs/a.md', content: 'x' }, { path: 'docs/a.md', content: 'y' }] },
  ]) {
    const s = setup({ script: [toolMsg('propose_changes', input), toolMsg('propose_changes', input), toolMsg('propose_changes', input)] });
    await s.h(post());
    assert.equal(s.saves.at(-1).p_status, 'failed', JSON.stringify(input).slice(0, 60));
  }
});

test('refusal, max_tokens and a text-only answer end as failed with a reason', async () => {
  for (const [msg, re] of [
    [{ stop_reason: 'refusal', content: [] }, /declined/],
    [{ stop_reason: 'max_tokens', content: [{ type: 'tool_use', id: 't', name: 'propose_changes', input: {} }] }, /too long/],
    [{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Which file?' }] }, /did not propose.*Which file\?/],
  ]) {
    const s = setup({ script: [msg] });
    await s.h(post());
    assert.equal(s.saves.at(-1).p_status, 'failed');
    assert.match(s.saves.at(-1).p_error, re);
  }
});

test('Claude and GitHub failures are stored without upstream detail', async () => {
  const s = setup({ failWith: Object.assign(new Error('sk-ant-leak?'), { status: 500 }) });
  await s.h(post());
  assert.equal(s.saves.at(-1).p_status, 'failed');
  assert.ok(!s.saves.at(-1).p_error.includes('sk-ant'));
  const g = setup({ gh: { failOn: 'GET /git/ref' } });
  await g.h(post());
  assert.match(g.saves.at(-1).p_error, /GitHub/);
});

test('missing GitHub configuration fails the proposal', async () => {
  const s = setup({ env: {} });
  await s.h(post());
  assert.match(s.saves.at(-1).p_error, /GitHub is not configured/);
});
