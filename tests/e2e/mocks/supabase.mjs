// Mock of https://abcdefghijklmnop.supabase.co (REST, rpc, Auth, Storage) for Playwright. In-memory tables;
// supports the PostgREST filters Circlo's data layer uses (eq, neq, in, gt/gte/lt/lte, is, ilike, or=(…ilike…), order, limit).
// Nothing here reaches the network. Unknown calls return 404 and are recorded in state.unhandled.
import { SUPABASE_ORIGIN, AUTH_STORAGE_KEY, businesses, listings, priceIndex, geocodeCache, users } from './fixtures.mjs';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
// Unsigned fake JWT (not a secret; the mock never verifies it).
export const TINY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
export const fakeJwt = (user, exp) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: user.id, role: 'authenticated', email: user.email, exp })}.test`;

export function sessionFor(user) {
  const exp = Math.floor(Date.now() / 1000) + 3600 * 24;
  return {
    access_token: fakeJwt(user, exp), refresh_token: 'refresh-test', token_type: 'bearer', expires_in: 86400, expires_at: exp,
    user: { id: user.id, aud: 'authenticated', role: 'authenticated', email: user.email, app_metadata: {}, user_metadata: { display_name: user.display_name }, created_at: '2026-10-01T00:00:00Z' },
  };
}

export function makeState() {
  const clone = (x) => structuredClone(x);
  return {
    tables: {
      profiles: Object.values(users).map(({ id, display_name, role, business_id }) => ({ id, display_name, role, business_id })),
      businesses: clone(businesses), business_contacts: [], listings: clone(listings), listing_photos: [],
      needs: [], conversations: [], messages: [], price_index: clone(priceIndex), geocode_cache: clone(geocodeCache),
      agent_proposals: [], audit_log: [],
    },
    rpc: {},                 // name -> (args, ctx) => result  (throw {status, code, message} for errors)
    signInResult: null,      // set to a user to let POST /auth/v1/token succeed; null -> invalid_credentials
    currentUser: null,
    calls: [],               // { method, path, query, body } for every Supabase request
    unhandled: [],
  };
}

const OPS = {
  eq: (a, b) => String(a) === b, neq: (a, b) => String(a) !== b,
  gt: (a, b) => a > Number(b), gte: (a, b) => a >= Number(b), lt: (a, b) => a < Number(b), lte: (a, b) => a <= Number(b),
  is: (a, b) => (b === 'null' ? a == null : String(a) === b),
  in: (a, b) => b.replace(/^\(|\)$/g, '').split(',').map((s) => s.replace(/^"|"$/g, '')).includes(String(a)),
  ilike: (a, b) => new RegExp('^' + b.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/\*/g, '.*') + '$', 'i').test(String(a ?? '')),
};
function matchFilter(row, col, spec) {
  const i = spec.indexOf('.');
  const op = spec.slice(0, i); const val = spec.slice(i + 1);
  const fn = OPS[op];
  return fn ? fn(row[col], val) : true;
}
function matchOr(row, expr) {
  const inner = expr.replace(/^\(|\)$/g, '');
  return inner.split(',').some((part) => { const [col, ...rest] = part.split('.'); return matchFilter(row, col, rest.join('.')); });
}

export function queryTable(rows, params) {
  let out = rows.filter((r) => {
    for (const [k, v] of params) {
      if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
      if (k === 'or') { if (!matchOr(r, v)) return false; } else if (!matchFilter(r, k, v)) return false;
    }
    return true;
  });
  const order = params.get('order');
  if (order) {
    const [col, dir] = order.split('.');
    out = [...out].sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (dir === 'desc' ? -1 : 1));
  }
  const limit = Number(params.get('limit'));
  return limit ? out.slice(0, limit) : out;
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

export async function installSupabaseMock(context, state) {
  await context.route('**://*.supabase.co/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    (state.hosts ??= new Set()).add(url.origin);   // any project host is answered by the mock; the fixture fails the test if it is not the expected one
    const method = req.method();
    const p = url.pathname;
    let body = null;
    try { body = req.postDataJSON(); } catch { body = req.postData() ?? null; }
    state.calls.push({ method, path: p, query: Object.fromEntries(url.searchParams), body });
    const json = (status, data, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(data) });
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });

    // ---- Auth ----
    if (p === '/auth/v1/token') {
      const u = state.signInResult;
      if (!u) return json(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      state.currentUser = u;
      return json(200, sessionFor(u));
    }
    if (p === '/auth/v1/user') return state.currentUser ? json(200, sessionFor(state.currentUser).user) : json(401, { code: 401, error_code: 'no_authorization', msg: 'no' });
    if (p === '/auth/v1/logout') { state.currentUser = null; return route.fulfill({ status: 204 }); }
    if (p.startsWith('/auth/v1/')) return json(200, {});

    // ---- Storage ----
    if (p.startsWith('/storage/v1/object/sign/') && method === 'POST') {
      const paths = body?.paths ?? [];
      return json(200, paths.map((path) => ({ path, signedURL: `/object/sign/listing-photos/${path}?token=t`, error: null })));
    }
    if (p.startsWith('/storage/v1/object/sign/')) return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    if (p.startsWith('/storage/v1/object/') && method === 'POST') { state.uploads = [...(state.uploads ?? []), p]; return json(200, { Key: p.replace('/storage/v1/object/', ''), Id: 'obj-1' }); }
    if (p.startsWith('/storage/v1/')) return json(200, []);

    // ---- RPC ----
    if (p.startsWith('/rest/v1/rpc/')) {
      const name = p.slice('/rest/v1/rpc/'.length);
      const fn = state.rpc[name];
      if (!fn) { state.unhandled.push(`rpc ${name}`); return json(404, { code: 'PGRST202', message: `no mock for rpc ${name}` }); }
      try { return json(200, (await fn(body ?? {}, state)) ?? null); } catch (e) { return json(e.status ?? 400, { code: e.code ?? 'P0001', message: e.message ?? 'error' }); }
    }

    // ---- Tables ----
    if (p.startsWith('/rest/v1/')) {
      const table = p.slice('/rest/v1/'.length);
      const rows = state.tables[table];
      if (!rows) { state.unhandled.push(`table ${table}`); return json(404, { code: '42P01', message: `no mock for ${table}` }); }
      const wantsObject = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
      if (method === 'GET' || method === 'HEAD') {
        const out = queryTable(rows, url.searchParams);
        const headers = { 'content-range': `0-${Math.max(out.length - 1, 0)}/${out.length}` };
        if (method === 'HEAD') return route.fulfill({ status: 200, headers: { ...headers, 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range' } });
        if (wantsObject) return out.length === 1 ? json(200, out[0], headers) : json(406, { code: 'PGRST116', message: 'The result contains 0 rows' });
        return json(200, out, { ...headers, 'access-control-expose-headers': 'content-range' });
      }
      if (method === 'POST') {
        const inserted = (Array.isArray(body) ? body : [body]).map((r, i) => ({ id: `gen-${rows.length + i + 1}`, created_at: new Date().toISOString(), ...r }));
        rows.push(...inserted);
        return json(201, wantsObject ? inserted[0] : inserted);
      }
      if (method === 'PATCH') {
        const hit = queryTable(rows, url.searchParams);
        const patch = body?.status === 'published' && state.forcePublishStatus ? { ...body, status: state.forcePublishStatus } : body;   // the database decides (hazard -> pending_review)
        hit.forEach((r) => Object.assign(r, patch));
        return json(200, wantsObject ? (hit[0] ?? null) : hit);
      }
      if (method === 'DELETE') { for (const r of queryTable(rows, url.searchParams)) rows.splice(rows.indexOf(r), 1); return route.fulfill({ status: 204 }); }
    }
    state.unhandled.push(`${method} ${p}`);
    return json(404, { message: 'unmocked supabase route' });
  });
}

/** Pre-seed a signed-in supabase-js session in localStorage before any page script runs. */
export async function signInAs(context, state, user) {
  state.currentUser = user;
  await context.addInitScript(([key, session]) => { try { localStorage.setItem(key, JSON.stringify(session)); } catch { /* opaque origin */ } }, [AUTH_STORAGE_KEY, sessionFor(user)]);
}
