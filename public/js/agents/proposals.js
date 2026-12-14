// Proposal data for the Agents page (Quinn). Reads and Reject go straight to Supabase (RLS: super admin
// only); propose and approve go through the functions. Every server answer is re-checked by the server
// on Approve, so nothing here is trusted for safety, only for display.
export const POLL_MS = 5000;
export const POLL_MAX_MS = 16 * 60_000; // background function limit is 15 minutes
export const OPEN = new Set(['queued', 'running']);

async function defaults() {
  const [{ getClient }, { apiFetch }] = await Promise.all([import('../supabase.js'), import('../api.js')]);
  return { db: getClient(), apiFetch };
}

export function makeProposals(depsPromise = defaults()) {
  const d = () => depsPromise;

  async function rpc(name, args) {
    const { db } = await d();
    const { data, error } = await db.rpc(name, args);
    if (error) throw Object.assign(new Error(friendlyDbError(error)), { code: error.code });
    return data;
  }

  return {
    /** Latest proposals, newest first. The diff and files are loaded only when one is opened. */
    async list({ agent, limit = 20 } = {}) {
      const { db } = await d();
      let q = db.from('agent_proposals').select('id, agent, request, status, error, commit_sha, created_at, updated_at')
        .order('created_at', { ascending: false }).limit(limit);
      if (agent) q = q.eq('agent', agent);
      const { data, error } = await q;
      if (error) throw new Error(friendlyDbError(error));
      return data ?? [];
    },
    async get(id) {
      const { db } = await d();
      const { data, error } = await db.from('agent_proposals')
        .select('id, agent, request, status, diff, error, commit_sha, created_at, updated_at').eq('id', id).maybeSingle();
      if (error) throw new Error(friendlyDbError(error));
      return data;
    },
    /** Creates the row (10 a day, in the database), then starts the background run. Returns the id. */
    async create({ agent, request }) {
      const id = await rpc('create_agent_proposal', { p_agent: agent, p_request: request });
      const { apiFetch } = await d();
      // The JWT must outlive the 15-minute background run (architecture plan, "Background token").
      await apiFetch('/api/agent-propose', { body: { proposal_id: id }, minTtlSeconds: 1200 });
      return id;
    },
    /** Polls until the proposal leaves queued/running, or 16 minutes pass. Calls onUpdate on each read. */
    async poll(id, { signal, onUpdate, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() } = {}) {
      const until = now() + POLL_MAX_MS;
      for (;;) {
        if (signal?.aborted) return null;
        const row = await this.get(id);
        onUpdate?.(row);
        if (!row || !OPEN.has(row.status)) return row;
        if (now() >= until) return { ...row, timedOut: true };
        await sleep(POLL_MS);
      }
    },
    async approve(id) {
      const { apiFetch } = await d();
      return apiFetch('/api/agent-approve', { body: { proposal_id: id } });
    },
    reject: (id) => rpc('reject_agent_proposal', { p_id: id }),
    approvalsUsed: () => rpc('approvals_used_this_month'),
  };
}

export function friendlyDbError(error) {
  if (error?.code === '54000') return error.message?.includes('proposals') ? 'You’ve reached today’s limit of 10 proposals. Try again tomorrow.' : 'A limit was reached. Try again later.';
  if (error?.code === '42501') return 'This is for Circlo admins.';
  if (error?.code === 'P0002') return 'This proposal changed. Reload the list.';
  if (error?.code === '23514') return 'That request is too long or the agent name is not valid.';
  return 'Something went wrong. Check your connection and try again.';
}

/** Status label + badge tone for a proposal row. "approved" without a commit means Not committed. */
export function statusView(row) {
  switch (row?.status) {
    case 'queued': return { label: 'Queued', tone: 'info' };
    case 'running': return { label: 'Working…', tone: 'info' };
    case 'ready': return { label: 'Ready to review', tone: 'accent' };
    case 'failed': return { label: 'Failed', tone: 'danger' };
    case 'approved': return { label: 'Not committed', tone: 'warning' };
    case 'committed': return { label: 'Committed', tone: 'success' };
    case 'rejected': return { label: 'Rejected', tone: 'neutral' };
    default: return { label: 'Unknown', tone: 'neutral' };
  }
}

/** Which actions a row offers. Reject is offered for 'approved' too (commit failed), per the plan,
 *  and for queued/running rows, so a stuck proposal can be cleared. */
export function actionsFor(row) {
  return {
    viewDiff: ['ready', 'approved', 'committed'].includes(row?.status),
    approve: row?.status === 'ready',
    // queued/running too: reject_agent_proposal allows it, and the background run then cannot save a result.
    reject: ['queued', 'running', 'ready', 'failed', 'approved'].includes(row?.status),
  };
}
