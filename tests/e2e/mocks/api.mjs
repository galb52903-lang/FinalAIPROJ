// Mock of Circlo's /api/* Netlify Functions, plus a tripwire for every external host the app must never call
// from tests (Claude, GitHub). Contracts: docs/architecture-plan.md section 5.
import { agents, identify, proposal, ids, DIFF } from './fixtures.mjs';

export const FORBIDDEN_HOSTS = ['api.anthropic.com', 'api.github.com', 'github.com', 'api.bls.gov', 'geocoding-api.open-meteo.com'];

export function makeApiState() {
  return {
    calls: [],               // { method, path, body }
    forbidden: [],           // urls that hit a forbidden host (the fixture fails the test if any)
    identify: 'success',     // key of fixtures.identify, or a { status, body } object
    agents: agents,
    approvalsUsed: 3,
    chat: { text: 'Hello from the mocked agent. I can help with tests.', stop_reason: 'end_turn', error: null, status: 200 },
    approve: { status: 200, body: null },   // override: { status, body }
    refresh: { status: 200, body: { rows_upserted: 42, series_count: 6, fetched_at: '2026-12-14T10:00:00Z' } },
    geocode: { status: 200, body: { query: '33139', lat: 25.7907, lon: -80.13, label: 'Miami Beach, Florida', cached: true } },
    match: { status: 200, body: null },
    proposeDelayMs: 0,
  };
}

const sse = (events) => events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join('');

export async function installApiMock(context, api, db) {
  // Tripwire: anything aimed at Claude/GitHub/BLS/Open-Meteo is aborted and recorded.
  for (const host of FORBIDDEN_HOSTS) {
    await context.route(`**://${host}/**`, (route) => { api.forbidden.push(route.request().url()); return route.abort('blockedbyclient'); });
  }

  await context.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.startsWith('/api/') === false) return route.fallback();
    const name = url.pathname.slice('/api/'.length);
    let body = null;
    try { body = req.postDataJSON(); } catch { /* none */ }
    api.calls.push({ method: req.method(), path: url.pathname, body, auth: req.headers()['authorization'] ?? null });
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: { 'cache-control': 'no-store' }, body: JSON.stringify(data) });
    const needAuth = () => {
      if (!(req.headers()['authorization'] ?? '').startsWith('Bearer ')) { json(401, { error: 'unauthenticated', message: 'Sign in first.' }); return true; }
      return false;
    };

    switch (name) {
      case 'identify-material': {
        if (needAuth()) return;
        const v = typeof api.identify === 'string' ? identify[api.identify] : api.identify;
        return route.fulfill({ status: v.status, contentType: 'application/json', headers: { 'cache-control': 'no-store', ...(v.headers ?? {}) }, body: JSON.stringify(v.body) });
      }
      case 'geocode': return json(api.geocode.status, api.geocode.body);
      case 'match': return json(api.match.status, api.match.body ?? { need_id: body?.need_id, origin: { lat: 25.79, lon: -80.13 }, results: [] });
      case 'refresh-prices': if (needAuth()) return; return json(api.refresh.status, api.refresh.body);
      case 'agents': {
        if (needAuth()) return;
        return json(200, { agents: api.agents, approvals_used: api.approvalsUsed, approvals_limit: 12 });
      }
      case 'agent-chat': {
        if (needAuth()) return;
        if (api.chat.status !== 200) return json(api.chat.status, api.chat.error ?? { error: 'rate_limited', message: 'Daily chat limit reached.' });
        const words = api.chat.text.split(/(?<= )/);
        const events = [...words.map((t) => ['text', { text: t }]), ['done', { stop_reason: api.chat.stop_reason }]];
        return route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }, body: sse(events) });
      }
      case 'agent-propose': {
        if (needAuth()) return;
        const row = db.tables.agent_proposals.find((r) => r.id === body?.proposal_id);
        if (row) { row.status = 'running'; setTimeout(() => Object.assign(row, { status: 'ready', diff: DIFF, files: proposal().files }), api.proposeDelayMs || 300); }
        return route.fulfill({ status: 202, headers: { 'cache-control': 'no-store' }, body: '' });
      }
      case 'agent-approve': {
        if (needAuth()) return;
        if (api.approve.body) return json(api.approve.status, api.approve.body);
        const row = db.tables.agent_proposals.find((r) => r.id === body?.proposal_id);
        if (!row || row.status !== 'ready') return json(409, { error: 'conflict', message: 'This proposal is not ready.' });
        row.status = 'committed'; row.commit_sha = 'a'.repeat(40); api.approvalsUsed += 1;
        return json(200, { proposal_id: row.id, commit_sha: row.commit_sha, approvals_used: api.approvalsUsed });
      }
      default: return json(404, { error: 'not_found', message: `no e2e mock for /api/${name}` });
    }
  });
}

/** RPCs the Agents page uses (browser goes straight to the database for these, plan section 5). */
export function installAgentRpcs(db, api) {
  db.rpc.create_agent_proposal = ({ p_agent, p_request }) => {
    const row = proposal({ id: ids.prop, agent: p_agent, request: p_request, status: 'queued', diff: null, files: null });
    db.tables.agent_proposals.push(row);
    return row.id;
  };
  db.rpc.reject_agent_proposal = ({ p_id }) => { const r = db.tables.agent_proposals.find((x) => x.id === p_id); if (r) r.status = 'rejected'; return null; };
  db.rpc.approvals_used_this_month = () => api.approvalsUsed;
}

/** RPCs for business creation and messaging (browser -> database, plan section 6). */
export function installMarketplaceRpcs(db) {
  db.rpc.create_business = ({ p_name, p_city, p_zip, p_contact_email, p_contact_phone }) => {
    if (!db.currentUser) throw { status: 401, code: '28000', message: 'not signed in' };
    const profile = db.tables.profiles.find((r) => r.id === db.currentUser.id);
    if (profile.business_id) throw { status: 409, code: '23505', message: 'already has a business' };
    db.tables.businesses.push({ id: ids.bizNew, name: p_name, city: p_city, zip: p_zip, lat: null, lon: null, verification: 'none', verified_at: null, created_at: new Date().toISOString() });
    db.tables.business_contacts.push({ business_id: ids.bizNew, email: p_contact_email, phone: p_contact_phone });
    profile.business_id = ids.bizNew;
    return ids.bizNew;
  };
  db.rpc.start_conversation = ({ p_listing_id }) => {
    const l = db.tables.listings.find((x) => x.id === p_listing_id);
    const me = db.tables.profiles.find((r) => r.id === db.currentUser?.id);
    if (!l || !me?.business_id) throw { status: 403, code: '42501', message: 'not allowed' };
    if (!db.tables.conversations.some((c) => c.id === ids.conv)) {
      db.tables.conversations.push({ id: ids.conv, listing_id: l.id, buyer_business_id: me.business_id, supplier_business_id: l.business_id, created_at: new Date().toISOString(), listing: { id: l.id, title: l.title }, buyer: { id: me.business_id, name: 'Buyer' }, supplier: l.business });
    }
    return ids.conv;
  };
  db.rpc.mark_conversation_read = () => null;
  db.rpc.unread_count = () => 0;
}
