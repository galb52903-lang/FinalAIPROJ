// POST /api/agent-propose -> this background function (Quinn). 15 min; the browser gets 202 at once and
// polls agent_proposals. Super admin only; AGENTS_ENABLED=false stops it.
// Flow: the browser calls rpc create_agent_proposal(p_agent, p_request) (10 a day, in the database), then
// POSTs {proposal_id}. Here: read the row -> (first run only) bump_ai_usage('agent_propose') -> 'running'
// -> tool loop (read_file, propose_changes) -> validate the model's files in code (allow-list, limits)
// -> diff against main -> 'ready' with {diff, files[{path, content, base_sha}]}, or 'failed' with a reason.
// Idempotent: Netlify retries a failed run after 1 and 2 minutes, so a row that is not queued/running is
// left alone, and the usage counter is bumped only when the row is still 'queued'.
// Nothing is committed here. Errors land in the row, never in the response.
import { error, json, readJson, requireMethod } from './_lib/http.mjs';
import { agentsLoader } from './_lib/agents-loader.mjs';
import { requestSettings } from './_lib/models.mjs';
import { anthropicClient, classifyClaudeError, isReadablePath, PROPOSE_TOOL, READ_TOOL, systemBlocks, validateProposal } from './_lib/claude.mjs';
import { githubConfig, makeGitHub, MAX_READ_BYTES } from './_lib/github.mjs';
import { unifiedDiff } from './_lib/diff.mjs';

export const DAILY_PROPOSE_LIMIT = 10;
export const MAX_ROUNDS = 12;
export const MAX_READS = 40;
export const MAX_BAD_PROPOSALS = 2;
export const DEADLINE_MS = 13 * 60_000; // under the 15-minute background limit
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_DIFF = 400_000;
const MAX_LISTED_PATHS = 1500;

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function makeHandler({ guard, loader, claude, github, env = process.env, now = () => Date.now(), log = console }) {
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
      .select('id, agent, request, status').eq('id', id).maybeSingle();
    if (readErr || !row) return error(404, 'not_found', 'No such proposal.');
    if (row.status !== 'queued' && row.status !== 'running') return json(200, { proposal_id: id, status: row.status }); // already done

    const save = async (status, fields = {}) => {
      const { error: e } = await db.rpc('save_agent_proposal_result', {
        p_id: id, p_status: status, p_diff: fields.diff ?? null, p_files: fields.files ?? null, p_error: fields.error ?? null,
      });
      if (e) throw Object.assign(new Error('could not save the proposal'), { saveFailed: true });
    };
    const fail = (message) => save('failed', { error: clip(message, 2000) });

    try {
      if (row.status === 'queued') {
        const { data: count, error: bumpErr } = await db.rpc('bump_ai_usage', { p_kind: 'agent_propose' });
        if (bumpErr) { await fail('The usage counter is not available. Try again later.'); return json(200, { proposal_id: id, status: 'failed' }); }
        if (count > DAILY_PROPOSE_LIMIT) { await fail(`Today's limit of ${DAILY_PROPOSE_LIMIT} proposals is reached.`); return json(200, { proposal_id: id, status: 'failed' }); }
        await save('running');
      }

      let agent;
      try { agent = loader().get(row.agent); } catch { agent = null; }
      if (!agent) { await fail(`Unknown agent "${row.agent}".`); return json(200, { proposal_id: id, status: 'failed' }); }
      const ghConf = githubConfig(env);
      if (!ghConf) { await fail('GitHub is not configured (GITHUB_TOKEN, GITHUB_REPO).'); return json(200, { proposal_id: id, status: 'failed' }); }

      const result = await runProposal({ agent, request: row.request, claude, gh: github(ghConf), deadline: now() + DEADLINE_MS, now });
      if (result.status === 'ready') await save('ready', { diff: result.diff, files: result.files });
      else await fail(result.error);
      return json(200, { proposal_id: id, status: result.status });
    } catch (err) {
      if (err?.saveFailed) { log.error?.(`agent-propose ${id}: save failed`); return error(502, 'upstream_error', 'Could not save.'); }
      log.error?.(`agent-propose ${id}: ${err?.name ?? 'Error'} ${err?.status ?? ''}`); // never the message: it may echo inputs
      const c = err?.status !== undefined && err?.name === 'GitHubError'
        ? { message: 'GitHub is not responding. Try again later.' }
        : classifyClaudeError(err);
      try { await fail(c.message); } catch { /* the row stays running; the UI times out */ }
      return json(200, { proposal_id: id, status: 'failed' });
    }
  };
}

/** The tool loop. Returns { status: 'ready', diff, files } or { status: 'failed', error }. */
export async function runProposal({ agent, request, claude, gh, deadline, now = () => Date.now() }) {
  const base = await gh.head();
  const paths = (await gh.listPaths(base.tree)).filter(isReadablePath).slice(0, MAX_LISTED_PATHS);
  const client = await claude();
  const { betas, ...settings } = requestSettings(agent.model_id, 'propose');
  const messages = [{
    role: 'user',
    content: `Change request from the super admin:\n<request>\n${request}\n</request>\n\n` +
      `Files you can read on main (${base.commit.slice(0, 7)}):\n${paths.join('\n')}`,
  }];
  let reads = 0;
  let badProposals = 0;

  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const remaining = deadline - now();
    if (remaining < 30_000) return { status: 'failed', error: 'The agent ran out of time. Try a smaller request.' };
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), remaining);
    let msg;
    try {
      msg = await client.beta.messages.stream(
        { ...settings, ...(betas ? { betas } : {}), system: systemBlocks(agent, 'propose'), tools: [READ_TOOL, PROPOSE_TOOL], messages },
        { signal: abort.signal },
      ).finalMessage();
    } finally { clearTimeout(timer); }

    // Typed failures before touching any tool input (structured-output-validation skill).
    if (msg.stop_reason === 'refusal') return { status: 'failed', error: 'The agent declined this request.' };
    if (msg.stop_reason === 'max_tokens') return { status: 'failed', error: 'The proposed change was too long. Ask for a smaller change.' };

    const uses = (msg.content || []).filter((b) => b.type === 'tool_use');
    if (!uses.length) {
      const text = (msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      return { status: 'failed', error: `The agent did not propose any file changes.${text ? ` It said: ${text}` : ''}` };
    }
    messages.push({ role: 'assistant', content: msg.content });

    const results = [];
    for (const use of uses) {
      if (use.name === 'propose_changes') {
        const v = validateProposal(use.input);
        if (v.value) return finish(v.value, gh, base);
        badProposals += 1;
        if (badProposals > MAX_BAD_PROPOSALS) return { status: 'failed', error: `The agent's proposal was rejected: ${v.problems.join('; ')}` };
        results.push({ type: 'tool_result', tool_use_id: use.id, is_error: true, content: `Rejected by the server: ${v.problems.join('; ')}. Fix it and call propose_changes again.` });
      } else if (use.name === 'read_file') {
        const p = use.input?.path;
        if (reads >= MAX_READS) results.push({ type: 'tool_result', tool_use_id: use.id, is_error: true, content: 'Read limit reached. Propose your change now.' });
        else if (!isReadablePath(p)) results.push({ type: 'tool_result', tool_use_id: use.id, is_error: true, content: 'That path cannot be read.' });
        else {
          reads += 1;
          const f = await gh.readFile(p, base.commit);
          let content;
          if (!f.exists) content = 'This file does not exist on main.';
          else if (f.content === null) content = 'This file cannot be shown (binary or too large).';
          else content = f.truncated ? `${f.content.slice(0, MAX_READ_BYTES)}\n[cut at 60 KB]` : f.content;
          results.push({ type: 'tool_result', tool_use_id: use.id, content });
        }
      } else {
        results.push({ type: 'tool_result', tool_use_id: use.id, is_error: true, content: 'Unknown tool.' });
      }
    }
    messages.push({ role: 'user', content: results }); // all results in ONE user message
  }
  return { status: 'failed', error: 'The agent used too many steps without proposing a change.' };
}

// Records, for each file, the blob it replaces on main (base_sha), so Approve can refuse if that file
// changed in the meantime, and builds the diff the admin reviews.
async function finish({ summary, files }, gh, base) {
  const out = [];
  const parts = [`Summary: ${summary}`, ''];
  for (const f of files) {
    const cur = await gh.readFile(f.path, base.commit);
    if (cur.exists && cur.content === null) return { status: 'failed', error: `${f.path} is binary or too large to change here.` };
    if (cur.exists && cur.truncated) return { status: 'failed', error: `${f.path} is over 60 KB; change it in Claude Code instead.` };
    out.push({ path: f.path, content: f.content, base_sha: cur.exists ? cur.sha : null });
    parts.push(unifiedDiff(f.path, cur.exists ? cur.content : null, f.content) || `(no change in ${f.path})\n`);
  }
  const diff = parts.join('\n');
  if (diff.length > MAX_DIFF) return { status: 'failed', error: 'The diff is too large to review. Ask for a smaller change.' };
  return { status: 'ready', diff, files: out };
}

let real;
export default async (req, context) => {
  real ??= makeHandler({
    guard: (await import('./_lib/guard.mjs')).guard,
    loader: agentsLoader,
    claude: anthropicClient,
    github: (conf) => makeGitHub(conf),
  });
  return real(req, context);
};
