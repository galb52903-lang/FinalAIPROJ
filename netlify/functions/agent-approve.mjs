// POST /api/agent-approve {proposal_id} (Quinn). Synchronous. Super admin only; AGENTS_ENABLED=false -> 503.
// 1. Read the row (RLS: admins only). Committed already -> 200 with the existing SHA (idempotent).
// 2. Re-check the stored files (shape, allow-list, limits) BEFORE spending one of the 12 monthly approvals.
// 3. rpc approve_agent_proposal: locks, checks the monthly limit, moves ready -> approved exactly once,
//    writes audit_log, returns the files. Those returned files are what gets committed; checked again.
// 4. One atomic commit on GITHUB_REPO main through the Git Data API, fast-forward only, never force.
//    Any file changed on main since the proposal, or main moving during the commit -> 409 main_moved.
// 5. rpc record_agent_commit. Any failure after step 3 leaves the row 'approved': the UI shows
//    "Not committed" and offers Reject (architecture plan, risk table). No automatic retry.
import { error, json, pgError, readJson, requireMethod } from './_lib/http.mjs';
import { checkFiles } from './_lib/allowlist.mjs';
import { githubConfig, makeGitHub } from './_lib/github.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const NOT_COMMITTED = 'Not committed.';

// One line, no control characters: the request text is user input and must not forge commit trailers.
const oneLine = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

export function commitMessage({ agent, request, id, userId }) {
  return `agent(${oneLine(agent, 64)}): ${oneLine(request, 60) || 'proposed change'}\n\n` +
    `Proposal: ${id}\nApproved-by: ${userId}\nVia: Circlo Agent Console`;
}

export function makeHandler({ guard, github, env = process.env, log = console }) {
  return async function handler(req) {
    const g = await guard(req, { role: 'super_admin', agent: true });
    if (g.error) return g.error;
    const bad = requireMethod(req, 'POST');
    if (bad) return bad;
    const r = await readJson(req, { maxBytes: 4 * 1024 });
    if (r.error) return r.error;
    const id = r.body.proposal_id;
    if (typeof id !== 'string' || !UUID.test(id)) return error(400, 'bad_request', 'proposal_id must be a UUID.');
    const db = g.supabase;

    const { data: row, error: readErr } = await db.from('agent_proposals')
      .select('id, agent, request, status, files, commit_sha').eq('id', id).maybeSingle();
    if (readErr) return pgError(readErr);
    if (!row) return error(404, 'not_found', 'No such proposal.');
    const used = async () => {
      const { data } = await db.rpc('approvals_used_this_month');
      return Number.isInteger(data) ? data : null;
    };
    if (row.status === 'committed') return json(200, { proposal_id: id, commit_sha: row.commit_sha, approvals_used: await used(), already: true });
    if (row.status === 'approved') return error(409, 'not_committed', `${NOT_COMMITTED} It was approved but the commit did not happen. Reject it and propose again.`);
    if (row.status !== 'ready') return error(409, 'conflict', `This proposal is ${row.status}, not ready.`);

    const pre = checkFiles(row.files);
    if (pre.length) return error(400, 'path_not_allowed', `This proposal cannot be committed: ${pre.join('; ')}. Reject it.`);
    const conf = githubConfig(env);
    if (!conf) return error(503, 'unavailable', 'GitHub is not configured, so nothing can be committed.');

    const { data: files, error: apprErr } = await db.rpc('approve_agent_proposal', { p_id: id });
    if (apprErr) return pgError(apprErr); // 54000 -> 429 monthly limit; P0002 -> 409 not ready (double click)
    const post = checkFiles(files);
    if (post.length) return error(400, 'path_not_allowed', `${NOT_COMMITTED} ${post.join('; ')}. Reject it.`);

    let result;
    try {
      result = await github(conf).commitFiles({ files, message: commitMessage({ agent: row.agent, request: row.request, id, userId: g.user.id }) });
    } catch (err) {
      log.error?.(`agent-approve ${id}: GitHub ${err?.status ?? 'error'}`);
      return error(502, 'upstream_error', `${NOT_COMMITTED} GitHub did not accept the commit. Reject it and propose again.`);
    }
    if (result.status === 'stale') {
      return error(409, 'main_moved', `${NOT_COMMITTED} main changed since this proposal was made${result.path ? ` (${result.path})` : ''}. Reject it and propose again.`);
    }

    const { error: recErr } = await db.rpc('record_agent_commit', { p_id: id, p_sha: result.commit });
    if (recErr) log.error?.(`agent-approve ${id}: committed ${result.commit} but record_agent_commit failed`);
    return json(200, { proposal_id: id, commit_sha: result.commit, approvals_used: await used(), recorded: !recErr });
  };
}

let real;
export default async (req, context) => {
  real ??= makeHandler({ guard: (await import('./_lib/guard.mjs')).guard, github: (conf) => makeGitHub(conf) });
  return real(req, context);
};
