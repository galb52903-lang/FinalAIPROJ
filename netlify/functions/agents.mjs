// GET /api/agents (Quinn). Super admin only. Lists every agent from the build-time agents.json with its
// resolved model ID, plus this month's approvals counter (decision 0012). No file contents are returned.
import { error, json, requireMethod } from './_lib/http.mjs';
import { agentsLoader } from './_lib/agents-loader.mjs';

export const APPROVALS_LIMIT = 12;

export function makeHandler({ guard, loader }) {
  return async function handler(req) {
    const g = await guard(req, { role: 'super_admin', agent: true });
    if (g.error) return g.error;
    const bad = requireMethod(req, 'GET');
    if (bad) return bad;

    let agents;
    try {
      agents = loader().list();
    } catch {
      return error(503, 'unavailable', 'The agent list is not available. Redeploy to rebuild it.');
    }
    let used = null;
    const { data, error: rpcError } = await g.supabase.rpc('approvals_used_this_month');
    if (!rpcError && Number.isInteger(data)) used = data;
    return json(200, { agents, approvals_used: used, approvals_limit: APPROVALS_LIMIT });
  };
}

let real;
export default async (req, context) => {
  real ??= makeHandler({ guard: (await import('./_lib/guard.mjs')).guard, loader: agentsLoader });
  return real(req, context);
};
