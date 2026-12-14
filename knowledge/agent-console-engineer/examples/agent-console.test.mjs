// Run: node --test knowledge/agent-console-engineer/examples/agent-console.test.mjs
// GitHub is mocked: the test records every call and never touches the real repository.
import test from 'node:test';
import assert from 'node:assert/strict';
import { commitProposal } from './atomic-commit.mjs';
import { checkPaths } from './allowlist.mjs';
import { textFromSse } from './sse.mjs';

function fakeGitHub({ refUpdateStatus = 200 } = {}) {
  const calls = [];
  let n = 0;
  const fetchImpl = async (url, opts) => {
    const path = new URL(url).pathname.replace('/repos/me/circlo', '');
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    calls.push({ method: opts.method, path, body });
    const ok = (json, status = 200) => ({ ok: status < 300, status, json: async () => json });
    if (path === '/git/ref/heads/main') return ok({ object: { sha: 'head1' } });
    if (path === '/git/commits/head1') return ok({ tree: { sha: 'tree1' } });
    if (path === '/git/blobs') return ok({ sha: `blob${++n}` }, 201);
    if (path === '/git/trees') return ok({ sha: 'tree2' }, 201);
    if (path === '/git/commits') return ok({ sha: 'commit2' }, 201);
    if (path === '/git/refs/heads/main') return ok({}, refUpdateStatus);
    return ok({}, 404);
  };
  return { calls, fetchImpl };
}

const files = [
  { path: 'public/index.html', content: '<h1>Circlo</h1>' },
  { path: 'docs/notes.md', content: '# Notes' },
];

test('one atomic commit: ref, commit, blobs, tree, commit, ref update without force', async () => {
  const gh = fakeGitHub();
  const r = await commitProposal({ repo: 'me/circlo', token: 't', files, message: 'agent: x (proposal 7)', fetchImpl: gh.fetchImpl });
  assert.deepEqual(r, { status: 'committed', commit: 'commit2' });
  assert.deepEqual(gh.calls.map((c) => `${c.method} ${c.path}`), [
    'GET /git/ref/heads/main', 'GET /git/commits/head1', 'POST /git/blobs', 'POST /git/blobs',
    'POST /git/trees', 'POST /git/commits', 'PATCH /git/refs/heads/main',
  ]);
  assert.equal(gh.calls.at(-1).body.force, undefined);
  assert.equal(gh.calls[4].body.base_tree, 'tree1');
  assert.deepEqual(gh.calls[5].body.parents, ['head1']);
});

test('main moved since we read it: returns stale, does not force', async () => {
  const gh = fakeGitHub({ refUpdateStatus: 422 });
  const r = await commitProposal({ repo: 'me/circlo', token: 't', files, message: 'm', fetchImpl: gh.fetchImpl });
  assert.equal(r.status, 'stale');
});

test('paths outside the allow-list are rejected before any GitHub call', async () => {
  const gh = fakeGitHub();
  await assert.rejects(
    commitProposal({ repo: 'me/circlo', token: 't', files: [{ path: 'netlify/functions/agent-chat.mjs', content: 'x' }], message: 'm', fetchImpl: gh.fetchImpl }),
    /rejected paths/,
  );
  assert.equal(gh.calls.length, 0);
});

test('allow-list rules', () => {
  assert.deepEqual(checkPaths([{ path: 'public/app.css', content: '' }, { path: 'data/match-weights.json', content: '' }]), []);
  for (const p of ['public/_headers', 'public/sw.js', 'netlify.toml', '.claude/agents/x.md', 'supabase/migrations/1.sql',
    'docs/../netlify.toml', '/etc/passwd', 'data/sub/x.json', 'package.json']) {
    assert.deepEqual(checkPaths([{ path: p, content: '' }]), [p], p);
  }
  assert.match(checkPaths(Array.from({ length: 11 }, (_, i) => ({ path: `docs/${i}.md`, content: '' })))[0], /too many/);
});

test('public/sw.js is rejected (decision 0011), other public files are not', () => {
  assert.deepEqual(checkPaths([{ path: 'public/sw.js', content: '' }]), ['public/sw.js']);
  assert.deepEqual(checkPaths([{ path: 'public/js/sw.js', content: '' }, { path: 'public/sw.json', content: '' }]), []);
});

test('SSE stream to text, including max_tokens notice', async () => {
  const frames = [
    'event: message_start\ndata: {"type":"message_start","message":{}}\n\n',
    'event: ping\ndata: {"type":"ping"}\n\nevent: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hel"}}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"lo"}}\n\nevent: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"max_tokens"}}\n\n',
  ];
  let out = '';
  for await (const t of textFromSse(frames)) out += t;
  assert.equal(out, 'Hello\n[Reply cut off: ask to continue]');
});
