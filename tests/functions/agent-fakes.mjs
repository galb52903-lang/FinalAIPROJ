// Fakes for the Agent Console function tests (Quinn). No network, no keys: Claude, GitHub and Supabase
// are all in memory. The guard is Kit's real makeGuard with fake deps, so 401/403/503/429 are real.
import { makeGuard } from '../../netlify/functions/_lib/guard.mjs';
import { makeAgentsLoader } from '../../netlify/functions/_lib/agents-loader.mjs';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const ADMIN = 'admin-token';
export const USER = 'user-token';
export const PID = '11111111-2222-4333-8444-555555555555';
export const SHA = (c) => c.repeat(40);

/** Fake per-request Supabase: agent_proposals rows and RPC handlers. */
export function fakeDb({ rows = [], rpc = {} } = {}) {
  const calls = [];
  const db = {
    rows,
    calls,
    from(table) {
      const filters = [];
      const q = {
        select() { return q; },
        eq(c, v) { filters.push((r) => r[c] === v); return q; },
        order() { return q; },
        limit() { return q; },
        async maybeSingle() {
          calls.push({ from: table });
          const hit = rows.filter((r) => filters.every((f) => f(r)));
          return { data: hit[0] ? structuredClone(hit[0]) : null, error: null };
        },
      };
      return q;
    },
    async rpc(name, args) {
      calls.push({ rpc: name, args });
      const fn = rpc[name];
      if (!fn) return { data: null, error: { code: '42883', message: 'no such function' } };
      try { return { data: await fn(args, db), error: null }; } catch (e) { return { data: null, error: { code: e.code ?? 'XX000', message: e.message } }; }
    },
  };
  return db;
}

/** Real guard with fake deps: ADMIN is super_admin, USER is a plain user, anything else is invalid. */
export function fakeGuard(db, { env = {}, usage = {} } = {}) {
  return makeGuard({
    supabase: db,
    verifyToken: async (t) => (t === ADMIN ? { sub: 'admin-1' } : t === USER ? { sub: 'user-1' } : null),
    loadProfile: async (id) => ({ role: id === 'admin-1' ? 'super_admin' : 'user', business_id: null }),
    loadVerification: async () => 'none',
    bumpUsage: async (id, kind) => { usage[kind] = (usage[kind] ?? 0) + 1; return usage[kind]; },
  }, env);
}

/** Loader over a temp _generated dir with two agents. */
export function fakeLoader() {
  const dir = mkdtempSync(path.join(tmpdir(), 'circlo-agents-'));
  const agents = [
    { name: 'agent-console-engineer', display_name: 'Quinn', description: 'Agent Console', model_alias: 'opus', personality: 'Careful.', knowledge_path: 'knowledge/agent-console-engineer/', knowledge_files: ['knowledge/agent-console-engineer/README.md'] },
    { name: 'api-integration-expert', display_name: 'Remy', description: 'APIs', model_alias: 'haiku', personality: 'Brisk.', knowledge_path: 'knowledge/api-integration-expert/', knowledge_files: [] },
  ];
  const prompts = {
    'agent-console-engineer': { instructions: '# Quinn instructions', knowledge: [{ path: 'knowledge/agent-console-engineer/README.md', content: 'Read me' }] },
    'api-integration-expert': { instructions: '# Remy instructions', knowledge: [] },
  };
  writeFileSync(path.join(dir, 'agents.json'), JSON.stringify({ agents }));
  writeFileSync(path.join(dir, 'agent-prompts.json'), JSON.stringify(prompts));
  const loader = makeAgentsLoader({ dir });
  return () => loader;
}

/** Fake Anthropic client. `script` is a list of turns; each turn is either an array of stream events
 *  (chat) or a final message object (propose). Records every request. */
export function fakeClaude(script = [], { failWith } = {}) {
  const requests = [];
  let i = 0;
  const client = {
    beta: {
      messages: {
        stream(params, opts) {
          requests.push({ params: structuredClone(params), signal: opts?.signal });
          const turn = script[i++];
          return {
            async *[Symbol.asyncIterator]() {
              if (failWith) throw failWith;
              for (const evt of Array.isArray(turn) ? turn : []) {
                if (opts?.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
                if (evt === 'WAIT') { await new Promise((r) => setTimeout(r, 30)); continue; }
                yield evt;
              }
            },
            async finalMessage() {
              if (failWith) throw failWith;
              return turn;
            },
          };
        },
      },
    },
  };
  return { requests, claude: async () => client };
}

export const textEvents = (...texts) => [
  { type: 'message_start', message: {} },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  ...texts.map((t) => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } })),
  { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
  { type: 'message_stop' },
];

/** Fake GitHub REST server. `files` maps path -> { sha, content } on main. Records calls in order. */
export function fakeGitHub({ files = {}, refUpdateStatus = 200, failOn = null, head = SHA('a'), tree = SHA('b') } = {}) {
  const calls = [];
  let blobN = 0;
  const fetchImpl = async (url, opts = {}) => {
    const u = new URL(url);
    const p = u.pathname.replace(/^\/repos\/me\/circlo/, '');
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    calls.push({ method: opts.method, path: p, query: u.search, body, headers: opts.headers });
    const res = (status, json) => ({ ok: status < 300, status, json: async () => json });
    const key = `${opts.method} ${p}`;
    if (failOn && key.startsWith(failOn)) return res(500, {});
    if (key === 'GET /git/ref/heads/main') return res(200, { object: { sha: head } });
    if (key === `GET /git/commits/${head}`) return res(200, { tree: { sha: tree } });
    if (key === `GET /git/trees/${tree}`) return res(200, { tree: Object.keys(files).map((path) => ({ path, type: 'blob' })) });
    if (opts.method === 'GET' && p.startsWith('/contents/')) {
      const fp = decodeURIComponent(p.slice('/contents/'.length));
      const f = files[fp];
      if (!f) return res(404, {});
      return res(200, { type: 'file', sha: f.sha, encoding: 'base64', content: Buffer.from(f.content).toString('base64') });
    }
    if (opts.method === 'GET' && p.startsWith('/git/blobs/')) {
      const f = Object.values(files).find((x) => x.sha === p.slice('/git/blobs/'.length));
      return f ? res(200, { encoding: 'base64', content: Buffer.from(f.content).toString('base64') }) : res(404, {});
    }
    if (key === 'POST /git/blobs') return res(201, { sha: SHA(String((++blobN) % 10)) });
    if (key === 'POST /git/trees') return res(201, { sha: SHA('c') });
    if (key === 'POST /git/commits') return res(201, { sha: SHA('d') });
    if (key === 'PATCH /git/refs/heads/main') return res(refUpdateStatus, {});
    return res(404, {});
  };
  return { calls, fetchImpl };
}

export const GH_ENV = { GITHUB_TOKEN: 'ghp_fake_not_real', GITHUB_REPO: 'me/circlo' };
