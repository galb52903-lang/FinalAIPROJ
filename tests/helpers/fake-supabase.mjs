// Fake Supabase for tests (Kit). No network, no keys, no supabase-js. Two pieces:
//
//  1. createFakeSupabase(): the SERVER side. Gives a `createClient` for _lib/supabase.mjs makeDeps (and your
//     own handler tests) that behaves like a per-request user client: auth.getClaims(token), from(table)
//     queries over in-memory rows, rpc(name, args) through handlers you register.
//
//       const fake = createFakeSupabase({
//         users: { u1: { email: 'a@acme.test' } },                       // id -> auth user
//         tables: { profiles: [{ id: 'u1', role: 'user', business_id: 'b1', businesses: { verification: 'none' } }] },
//         rpc: { bump_ai_usage: ({ p_kind }, { userId }) => fake.counter(`${userId}:${p_kind}`) },
//       });
//       const token = fake.tokenFor('u1');
//       const guard = makeGuard((t) => makeDeps(fake.createClient, ENV, t));
//
//  2. createFakeBrowserClient(): the BROWSER side, for public/js/auth.js: auth.signUp, signInWithPassword,
//     signInWithOAuth, resetPasswordForEmail, updateUser, signOut, verifyOtp, resend, getSession, refreshSession,
//     onAuthStateChange. Set `client.next.<method> = { data, error }` to script the next answer.
//
// Row-level security is NOT emulated by default. Pass `rls(table, op, row, ctx)` to deny rows, or test the real
// policies with tests/db (Postgres).
import { fakeJwt } from './fake-request.mjs';

export const TEST_ENV = Object.freeze({
  SUPABASE_URL: 'https://abcdefghij.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_key_not_real',
});

const clone = (v) => (v === undefined ? v : structuredClone(v));

function pickColumns(row, columns) {
  if (!columns || columns.trim() === '*') return clone(row);
  const out = {};
  let depth = 0; let cur = '';
  const parts = [];
  for (const ch of columns) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  for (const part of parts) {
    const name = part.trim().replace(/\(.*$/s, '').replace(/^.*:/, '').trim(); // "businesses(verification)" -> businesses
    if (!name) continue;
    if (name === '*') return clone(row);
    if (name in row) out[name] = clone(row[name]);
  }
  return out;
}

class Query {
  constructor(fake, table, ctx) {
    Object.assign(this, { fake, table, ctx, op: 'select', columns: '*', filters: [], orderBy: null, max: null, payload: null, wantOne: null });
  }
  select(columns = '*') { if (this.op === 'select') this.columns = columns; else this.returning = columns; return this; }
  insert(rows) { this.op = 'insert'; this.payload = rows; return this; }
  update(patch) { this.op = 'update'; this.payload = patch; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c, v) { this.filters.push((r) => r[c] === v); return this; }
  neq(c, v) { this.filters.push((r) => r[c] !== v); return this; }
  in(c, vs) { this.filters.push((r) => vs.includes(r[c])); return this; }
  is(c, v) { this.filters.push((r) => (v === null ? r[c] == null : r[c] === v)); return this; }
  gte(c, v) { this.filters.push((r) => r[c] >= v); return this; }
  lte(c, v) { this.filters.push((r) => r[c] <= v); return this; }
  order(c, { ascending = true } = {}) { this.orderBy = { c, ascending }; return this; }
  limit(n) { this.max = n; return this; }
  maybeSingle() { this.wantOne = 'maybe'; return this; }
  single() { this.wantOne = 'single'; return this; }

  run() {
    const { fake, table, ctx } = this;
    this.fake.calls.push({ type: 'from', table, op: this.op, userId: ctx.userId });
    if (this.fake.failTables.has(table)) return { data: null, error: { code: 'XX000', message: 'simulated database failure' } };
    const rows = (fake.tables[table] ??= []);
    const allowed = (op, row) => fake.rls(table, op, row, ctx) !== false;
    if (this.op === 'insert') {
      const list = (Array.isArray(this.payload) ? this.payload : [this.payload]).map(clone);
      if (list.some((r) => !allowed('insert', r))) return { data: null, error: { code: '42501', message: 'permission denied' } };
      rows.push(...list);
      return { data: this.returning ? list.map((r) => pickColumns(r, this.returning)) : null, error: null };
    }
    let hit = rows.filter((r) => this.filters.every((f) => f(r)) && allowed(this.op, r));
    if (this.op === 'update') { hit.forEach((r) => Object.assign(r, clone(this.payload))); return { data: this.returning ? hit.map((r) => pickColumns(r, this.returning)) : null, error: null }; }
    if (this.op === 'delete') { fake.tables[table] = rows.filter((r) => !hit.includes(r)); return { data: null, error: null }; }
    if (this.orderBy) hit = [...hit].sort((a, b) => (a[this.orderBy.c] > b[this.orderBy.c] ? 1 : -1) * (this.orderBy.ascending ? 1 : -1));
    if (this.max != null) hit = hit.slice(0, this.max);
    const out = hit.map((r) => pickColumns(r, this.columns));
    if (this.wantOne === 'maybe') return out.length > 1 ? { data: null, error: { code: 'PGRST116', message: 'multiple rows' } } : { data: out[0] ?? null, error: null };
    if (this.wantOne === 'single') return out.length === 1 ? { data: out[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'expected one row' } };
    return { data: out, error: null };
  }
  then(resolve, reject) { return Promise.resolve(this.run()).then(resolve, reject); }
}

export function createFakeSupabase({ users = {}, tables = {}, rpc = {}, rls = () => true } = {}) {
  const fake = {
    users: clone(users),
    tables: clone(tables),
    rpcHandlers: { ...rpc },
    rls,
    calls: [],
    failTables: new Set(),
    tokens: new Map(),
    counters: new Map(),
    claimsErrors: false,
    /** A token the fake accepts for this user. `claims` can add e.g. { is_anonymous: true }. */
    tokenFor(userId, claims = {}) {
      const token = fakeJwt({ sub: userId, ...claims });
      fake.tokens.set(token, { sub: userId, role: 'authenticated', ...claims });
      return token;
    },
    /** A counter helper for bump_ai_usage handlers: fake.counter('u1:identify') -> 1, 2, 3 … */
    counter(key) { const n = (fake.counters.get(key) ?? 0) + 1; fake.counters.set(key, n); return n; },
    createClient(url, key, options = {}) {
      fake.calls.push({ type: 'createClient', url, key, options });
      const auth = options.global?.headers?.Authorization ?? options.global?.headers?.authorization ?? '';
      const bearer = auth.replace(/^Bearer\s+/i, '');
      const claims = fake.tokens.get(bearer) ?? null;
      const ctx = { userId: claims?.sub ?? null, key };
      return {
        auth: {
          getClaims: async (token) => {
            fake.calls.push({ type: 'getClaims' });
            if (fake.claimsErrors) return { data: null, error: { message: 'jwks unavailable' } };
            const c = fake.tokens.get(token);
            return c ? { data: { claims: clone(c) }, error: null } : { data: null, error: { message: 'invalid JWT' } };
          },
        },
        from: (table) => new Query(fake, table, ctx),
        rpc: async (name, args = {}) => {
          fake.calls.push({ type: 'rpc', name, args, userId: ctx.userId });
          const handler = fake.rpcHandlers[name];
          if (!handler) return { data: null, error: { code: '42883', message: `function ${name} does not exist` } };
          try { return { data: await handler(args, ctx), error: null }; } catch (err) { return { data: null, error: { code: err.code ?? 'XX000', message: err.message } }; }
        },
      };
    },
  };
  return fake;
}

// ---------- browser side ----------
const user = (over = {}) => ({ id: 'user-1', email: 'ana@acme.test', user_metadata: {}, ...over });

export function createFakeBrowserClient({ session = null, now = () => Math.floor(Date.now() / 1000) } = {}) {
  const listeners = new Set();
  const state = { session };
  const calls = [];
  const next = {}; // next.signUp = { data, error } scripts the next call of that method, once
  const answer = (method, fallback) => { const a = next[method] ?? fallback; delete next[method]; return a; };
  const emit = (event) => listeners.forEach((cb) => cb(event, state.session));
  const makeSession = (u = user(), ttl = 3600) => ({ access_token: fakeJwt({ sub: u.id }, { expiresInSeconds: ttl }), refresh_token: 'r', expires_at: now() + ttl, user: u });

  const client = {
    calls, next, state, emit,
    makeSession,
    auth: {
      async signUp(args) { calls.push(['signUp', args]); return answer('signUp', { data: { user: user({ email: args.email }), session: null }, error: null }); },
      async signInWithPassword(args) {
        calls.push(['signInWithPassword', args]);
        const a = answer('signInWithPassword', { data: { session: makeSession(user({ email: args.email })) }, error: null });
        if (!a.error) { state.session = a.data.session; emit('SIGNED_IN'); }
        return a;
      },
      async signInWithOAuth(args) { calls.push(['signInWithOAuth', args]); return answer('signInWithOAuth', { data: { provider: args.provider, url: 'https://accounts.google.test/' }, error: null }); },
      async resetPasswordForEmail(email, opts) { calls.push(['resetPasswordForEmail', email, opts]); return answer('resetPasswordForEmail', { data: {}, error: null }); },
      async resend(args) { calls.push(['resend', args]); return answer('resend', { data: {}, error: null }); },
      async updateUser(args) { calls.push(['updateUser', args]); return answer('updateUser', { data: { user: state.session?.user ?? user() }, error: null }); },
      async verifyOtp(args) {
        calls.push(['verifyOtp', args]);
        const a = answer('verifyOtp', { data: { session: makeSession() }, error: null });
        if (!a.error) { state.session = a.data.session; emit('SIGNED_IN'); }
        return a;
      },
      async signOut(opts) { calls.push(['signOut', opts]); state.session = null; emit('SIGNED_OUT'); return answer('signOut', { error: null }); },
      async getSession() { return { data: { session: state.session }, error: null }; },
      async refreshSession() {
        calls.push(['refreshSession']);
        const a = answer('refreshSession', null);
        if (a) return a;
        if (!state.session) return { data: { session: null }, error: { message: 'no session' } };
        state.session = { ...makeSession(state.session.user), refresh_token: 'r2' };
        emit('TOKEN_REFRESHED');
        return { data: { session: state.session }, error: null };
      },
      onAuthStateChange(cb) { listeners.add(cb); return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } }; },
    },
    from: (table) => new Query({ calls, tables: client.tables, rls: () => true, failTables: new Set() }, table, { userId: state.session?.user?.id ?? null }),
    tables: {},
  };
  return client;
}
