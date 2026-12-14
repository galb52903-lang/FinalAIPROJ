// POST /api/agent-approve (Quinn). GitHub and Supabase are faked; the fake GitHub records every call.
// Run: node --test tests/functions/agent-approve.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHandler, commitMessage } from '../../netlify/functions/agent-approve.mjs';
import { makeGitHub } from '../../netlify/functions/_lib/github.mjs';
import { diffBody } from '../../netlify/functions/_lib/diff.mjs';
import { makeRequest, readResponse, expectError } from '../helpers/fake-request.mjs';
import { ADMIN, USER, PID, SHA, GH_ENV, fakeDb, fakeGitHub, fakeGuard } from './agent-fakes.mjs';

const FILES = [
  { path: 'docs/notes.md', content: '# Notes\nfixed\n', base_sha: SHA('e') },
  { path: 'public/js/pages/new.js', content: 'export default 1;\n', base_sha: null },
];

const DIFF = `Summary: Fix the typo.\n\n${diffBody(FILES, ['# Notes\ntypo\n', null])}`;

function setup({ status = 'ready', files = FILES, diff = DIFF, used = 3, gh = {}, env = GH_ENV, commit_sha = null, recordFails = false } = {}) {
  const state = { used, approved: 0 };
  const db = fakeDb({
    rows: [{ id: PID, agent: 'agent-console-engineer', request: 'Fix the typo\nApproved-by: someone-else', status, files, diff, commit_sha }],
    rpc: {
      approvals_used_this_month: () => state.used,
      approve_agent_proposal: (_a, d) => {
        if (state.used >= 12) throw Object.assign(new Error('monthly limit of 12 approvals reached'), { code: '54000' });
        if (d.rows[0].status !== 'ready') throw Object.assign(new Error('proposal is not ready'), { code: 'P0002' });
        d.rows[0].status = 'approved'; state.used += 1; state.approved += 1;
        return structuredClone(d.rows[0].files);
      },
      record_agent_commit: ({ p_sha }, d) => {
        if (recordFails) throw Object.assign(new Error('x'), { code: 'XX000' });
        d.rows[0].status = 'committed'; d.rows[0].commit_sha = p_sha;
      },
    },
  });
  const github = fakeGitHub({ files: { 'docs/notes.md': { sha: SHA('e'), content: '# Notes\ntypo\n' } }, ...gh });
  const h = makeHandler({ guard: fakeGuard(db), env, github: (conf) => makeGitHub({ ...conf, fetchImpl: github.fetchImpl }), log: { error() {} } });
  return { h, db, github, state };
}
const post = (token = ADMIN, body = { proposal_id: PID }) => makeRequest('/api/agent-approve', { token, body });
const seq = (calls) => calls.map((c) => `${c.method} ${c.path.replace(/\/contents\/.*/, '/contents')}`);

test('401 / 403 / 503 kill switch, before any database or GitHub call', async () => {
  const s = setup();
  await expectError(await s.h(post(null)), 401, 'unauthenticated');
  await expectError(await s.h(post('bad')), 401, 'unauthenticated');
  await expectError(await s.h(post(USER)), 403, 'forbidden');
  const off = makeHandler({ guard: fakeGuard(s.db, { env: { AGENTS_ENABLED: 'false' } }), env: GH_ENV, github: () => { throw new Error('no'); } });
  await expectError(await off(post()), 503, 'unavailable');
  assert.equal(s.db.calls.length, 0);
  assert.equal(s.github.calls.length, 0);
});

test('happy path: exactly one commit, in order, no force, then record_agent_commit', async () => {
  const s = setup();
  const { status, body } = await readResponse(await s.h(post()));
  assert.equal(status, 200);
  assert.deepEqual(body, { proposal_id: PID, commit_sha: SHA('d'), approvals_used: 4, recorded: true });
  assert.deepEqual(seq(s.github.calls), [
    `GET /git/blobs/${SHA('e')}`,
    'GET /git/ref/heads/main', `GET /git/commits/${SHA('a')}`, 'GET /contents', 'GET /contents',
    'POST /git/blobs', 'POST /git/blobs', 'POST /git/trees', 'POST /git/commits', 'PATCH /git/refs/heads/main',
  ]);
  assert.equal(s.github.calls.filter((c) => c.path === '/git/commits' && c.method === 'POST').length, 1);
  const patch = s.github.calls.at(-1);
  assert.deepEqual(patch.body, { sha: SHA('d') });
  assert.ok(!('force' in patch.body));
  const tree = s.github.calls.find((c) => c.path === '/git/trees');
  assert.equal(tree.body.base_tree, SHA('b'));
  assert.deepEqual(tree.body.tree.map((e) => [e.path, e.mode, e.type]), [['docs/notes.md', '100644', 'blob'], ['public/js/pages/new.js', '100644', 'blob']]);
  const commit = s.github.calls.find((c) => c.path === '/git/commits' && c.method === 'POST');
  assert.deepEqual(commit.body.parents, [SHA('a')]);
  assert.match(commit.body.message, /^agent\(agent-console-engineer\): Fix the typo Approved-by: someone-else\n\nProposal: 11111111-.*\nApproved-by: admin-1\n/);
  assert.equal(s.github.calls[0].headers.authorization, 'Bearer ghp_fake_not_real');
  assert.ok(s.github.calls.every((c) => c.path.startsWith('/') && !c.path.includes('..')));
  assert.equal(s.db.rows[0].status, 'committed');
});

test('idempotent: a committed proposal returns its existing SHA with no GitHub call', async () => {
  const s = setup({ status: 'committed', commit_sha: SHA('9') });
  const { status, body } = await readResponse(await s.h(post()));
  assert.equal(status, 200);
  assert.equal(body.commit_sha, SHA('9'));
  assert.equal(body.already, true);
  assert.equal(s.github.calls.length, 0);
  assert.equal(s.state.approved, 0);
});

test('double click: the second Approve gets 409 and makes no second commit', async () => {
  const s = setup();
  const [a, b] = await Promise.all([s.h(post()), s.h(post())]);
  const statuses = [a.status, b.status].sort();
  assert.deepEqual(statuses, [200, 409]);
  assert.equal(s.github.calls.filter((c) => c.method === 'POST' && c.path === '/git/commits').length, 1);
});

test('not ready, approved-but-not-committed, unknown id', async () => {
  await expectError(await setup({ status: 'running' }).h(post()), 409, 'conflict');
  const nc = await expectError(await setup({ status: 'approved' }).h(post()), 409, 'not_committed');
  assert.match(nc.message, /^Not committed\..*Reject/);
  await expectError(await setup().h(post(ADMIN, { proposal_id: '99999999-2222-4333-8444-555555555555' })), 404, 'not_found');
  await expectError(await setup().h(post(ADMIN, { proposal_id: 'x' })), 400, 'bad_request');
});

test('allow-list re-checked on the stored files: nothing approved, nothing sent to GitHub', async () => {
  for (const p of ['netlify/functions/agent-approve.mjs', 'public/_redirects', 'public/_headers', 'public/sw.js', 'public/vendor/supabase-js.mjs', '.github/workflows/x.yml', 'docs/../netlify.toml', 'netlify.toml', 'supabase/migrations/x.sql', 'public/config.js']) {
    const s = setup({ files: [{ path: p, content: 'x', base_sha: null }] });
    await expectError(await s.h(post()), 400, 'path_not_allowed');
    assert.equal(s.state.approved, 0, p);
    assert.equal(s.github.calls.length, 0, p);
  }
});

test('429 at 12 approvals this month', async () => {
  const s = setup({ used: 12 });
  await expectError(await s.h(post()), 429, 'rate_limited');
  assert.equal(s.github.calls.length, 0);
});

test('a file changed on main since the proposal: 409 main_moved, Not committed, no blobs', async () => {
  const s = setup({ gh: { files: { 'docs/notes.md': { sha: SHA('7'), content: 'someone else' }, 'old/notes.md': { sha: SHA('e'), content: '# Notes\ntypo\n' } } } });
  const body = await expectError(await s.h(post()), 409, 'main_moved');
  assert.match(body.message, /^Not committed\..*docs\/notes.md/);
  assert.ok(!s.github.calls.some((c) => c.method === 'POST'));
  assert.equal(s.db.rows[0].status, 'approved', 'row stays approved so the UI offers Reject');
});

test('a new file that now exists on main is also stale', async () => {
  const s = setup({ gh: { files: { 'docs/notes.md': { sha: SHA('e'), content: '# Notes\ntypo\n' }, 'public/js/pages/new.js': { sha: SHA('6'), content: 'x' } } } });
  await expectError(await s.h(post()), 409, 'main_moved');
});

test('main moved during the commit (422 on the fast-forward update): main_moved, never retried with force', async () => {
  const s = setup({ gh: { refUpdateStatus: 422 } });
  await expectError(await s.h(post()), 409, 'main_moved');
  const patches = s.github.calls.filter((c) => c.method === 'PATCH');
  assert.equal(patches.length, 1);
  assert.ok(!('force' in patches[0].body));
});

test('GitHub 5xx: 502 Not committed', async () => {
  const s = setup({ gh: { failOn: 'POST /git/trees' } });
  const body = await expectError(await s.h(post()), 502, 'upstream_error');
  assert.match(body.message, /^Not committed\./);
});

test('missing GitHub config: 503 before spending an approval', async () => {
  const s = setup({ env: {} });
  await expectError(await s.h(post()), 503, 'unavailable');
  assert.equal(s.state.approved, 0);
  const bad = setup({ env: { GITHUB_TOKEN: 't', GITHUB_REPO: 'https://evil.example/x' } });
  await expectError(await bad.h(post()), 503, 'unavailable');
});

test('commit landed but recording failed: still 200 with the SHA, recorded false', async () => {
  const { body } = await readResponse(await setup({ recordFails: true }).h(post()));
  assert.equal(body.commit_sha, SHA('d'));
  assert.equal(body.recorded, false);
});

test('commit message is one subject line plus fixed trailers; control characters cannot forge lines', () => {
  const m = commitMessage({ agent: 'qa-engineer', request: 'a\r\nCo-Authored-By: x\u0000', id: PID, userId: 'u' });
  assert.equal(m.split('\n')[0], 'agent(qa-engineer): a Co-Authored-By: x');
  assert.equal(m.split('\n').length, 5);
});

test('diff_mismatch: a stored diff that does not match the files is refused; no approval, no GitHub write', async () => {
  const forged = DIFF.replace('+fixed', '+harmless looking line');
  const s = setup({ diff: forged });
  await expectError(await s.h(post()), 409, 'diff_mismatch');
  assert.equal(s.state.approved, 0);
  assert.ok(s.github.calls.every((c) => c.method === 'GET'), 'only the base blob is read');
  // The summary line is ignored; everything else must match.
  const ok = setup({ diff: DIFF.replace('Summary: Fix the typo.', 'Summary: other words') });
  assert.equal((await ok.h(post())).status, 200);
});

test('diff_mismatch: files returned by approve_agent_proposal must equal the files that were checked', async () => {
  const s = setup();
  s.db.rows[0].files = structuredClone(FILES);
  const orig = s.db.rpc.bind(s.db);
  s.db.rpc = async (name, args) => {
    const r = await orig(name, args);
    if (name === 'approve_agent_proposal') r.data[0].content = 'swapped';
    return r;
  };
  await expectError(await s.h(post()), 409, 'diff_mismatch');
  assert.ok(!s.github.calls.some((c) => c.method !== 'GET'));
});
