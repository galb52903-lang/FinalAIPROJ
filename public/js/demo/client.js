// A stand-in for the supabase-js client, used only in setup mode (no Supabase settings at build time).
// It answers the queries the app makes from the in-memory demo data in ./data.js. Changes last until the
// page is reloaded. Nothing is sent anywhere.
import { seed, demoPhoto, DEMO_USER_ID } from './data.js';

let db = null;
const tables = () => (db ??= seed());
const now = () => new Date().toISOString();
let seq = 1000;
const newId = (t) => `${t.slice(0, 3)}-${Date.now().toString(36)}-${(seq += 1)}`;

// ---------- auth ----------
const SIGNED_OUT_KEY = 'circlo-demo-signed-out';
const listeners = new Set();
function readSignedIn() { try { return sessionStorage.getItem(SIGNED_OUT_KEY) !== '1'; } catch { return true; } }
let signedIn = readSignedIn();
function session() {
  if (!signedIn) return null;
  return {
    access_token: 'demo', refresh_token: 'demo', token_type: 'bearer',
    expires_at: Math.floor(Date.now() / 1000) + 86_400,
    user: { id: DEMO_USER_ID, email: 'demo@circlo.example', user_metadata: { full_name: 'Demo Admin' } },
  };
}
function emit(event) { for (const cb of listeners) setTimeout(() => cb(event, session()), 0); }
function setSignedIn(v) {
  signedIn = v;
  try { if (v) sessionStorage.removeItem(SIGNED_OUT_KEY); else sessionStorage.setItem(SIGNED_OUT_KEY, '1'); } catch { /* private mode */ }
  emit(v ? 'SIGNED_IN' : 'SIGNED_OUT');
}
const ok = (data = {}) => ({ data, error: null });

const auth = {
  async getSession() { return ok({ session: session() }); },
  async getUser() { return ok({ user: session()?.user ?? null }); },
  async refreshSession() { return ok({ session: session() }); },
  onAuthStateChange(cb) {
    listeners.add(cb);
    setTimeout(() => cb('INITIAL_SESSION', session()), 0);
    return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } };
  },
  async signInWithPassword() { setSignedIn(true); return ok({ session: session(), user: session().user }); },
  async signUp() { setSignedIn(true); return ok({ session: session(), user: session().user }); },
  async signInWithOAuth() { setSignedIn(true); setTimeout(() => location.assign('/'), 50); return ok({}); },
  async signOut() { setSignedIn(false); return ok(); },
  async resetPasswordForEmail() { return ok(); },
  async resend() { return ok(); },
  async updateUser() { return ok({ user: session()?.user ?? null }); },
  async verifyOtp() { setSignedIn(true); return ok({ session: session() }); },
  async exchangeCodeForSession() { setSignedIn(true); return ok({ session: session() }); },
};

// ---------- embedded relations (the select strings the app uses) ----------
const pickCols = (row, cols) => Object.fromEntries(cols.map((c) => [c, row?.[c] ?? null]));
function embed(table, row) {
  const t = tables();
  if (table === 'listings') {
    const b = t.businesses.find((x) => x.id === row.business_id);
    return {
      ...row,
      business: b ? pickCols(b, ['name', 'city', 'verification']) : null,
      photos: t.listing_photos.filter((p) => p.listing_id === row.id).map((p) => pickCols(p, ['id', 'storage_path', 'position'])),
    };
  }
  if (table === 'conversations') {
    const name = (id) => ({ name: t.businesses.find((x) => x.id === id)?.name ?? 'A business' });
    return { ...row, listing: { title: t.listings.find((l) => l.id === row.listing_id)?.title ?? 'A listing' }, buyer: name(row.buyer_business_id), supplier: name(row.supplier_business_id) };
  }
  if (table === 'listing_reports') {
    const l = t.listings.find((x) => x.id === row.listing_id);
    return { ...row, listing: l ? pickCols(l, ['id', 'title', 'status']) : null };
  }
  return { ...row };
}

// Only the demo account's own rows, where RLS would limit them.
function visible(table, rows) {
  if (table === 'needs') return rows.filter((r) => r.business_id === 'b1');
  if (table === 'conversations') return rows.filter((r) => r.buyer_business_id === 'b1' || r.supplier_business_id === 'b1');
  if (table === 'listings') return rows.filter((r) => ['published'].includes(r.status) || r.business_id === 'b1' || signedIn);
  return rows;
}

const ilike = (v, pattern) => {
  const re = new RegExp('^' + String(pattern).split('%').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i');
  return re.test(String(v ?? ''));
};

class Query {
  constructor(table) { this.table = table; this.op = 'select'; this.preds = []; this.sorts = []; this.max = null; this.mode = null; this.opts = {}; }
  select(_cols, opts = {}) { this.returning = true; this.opts = { ...this.opts, ...opts }; return this; }
  insert(rows) { this.op = 'insert'; this.payload = Array.isArray(rows) ? rows : [rows]; return this; }
  upsert(rows) { this.op = 'upsert'; this.payload = Array.isArray(rows) ? rows : [rows]; return this; }
  update(patch) { this.op = 'update'; this.payload = patch; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c, v) { this.preds.push((r) => r[c] === v || String(r[c]) === String(v)); return this; }
  neq(c, v) { this.preds.push((r) => r[c] !== v); return this; }
  gt(c, v) { this.preds.push((r) => r[c] > v); return this; }
  gte(c, v) { this.preds.push((r) => r[c] >= v); return this; }
  lt(c, v) { this.preds.push((r) => r[c] < v); return this; }
  lte(c, v) { this.preds.push((r) => r[c] <= v); return this; }
  in(c, vs) { const s = new Set(vs.map(String)); this.preds.push((r) => s.has(String(r[c]))); return this; }
  is(c, v) { this.preds.push((r) => (r[c] ?? null) === v); return this; }
  ilike(c, p) { this.preds.push((r) => ilike(r[c], p)); return this; }
  like(c, p) { return this.ilike(c, p); }
  contains(c, vs) { this.preds.push((r) => Array.isArray(r[c]) && vs.every((v) => r[c].includes(v))); return this; }
  match(obj) { for (const [k, v] of Object.entries(obj)) this.eq(k, v); return this; }
  not() { return this; }
  filter() { return this; }
  or(expr) {
    const parts = String(expr).split(',').map((p) => p.split('.')).filter((p) => p.length >= 3);
    this.preds.push((r) => parts.some(([c, op, ...rest]) => {
      const v = rest.join('.');
      if (op === 'ilike' || op === 'like') return ilike(r[c], v);
      if (op === 'eq') return String(r[c]) === v;
      return false;
    }));
    return this;
  }
  order(c, { ascending = true } = {}) { this.sorts.push([c, ascending]); return this; }
  limit(n) { this.max = n; return this; }
  range(a, b) { this.offset = a; this.max = b - a + 1; return this; }
  single() { this.mode = 'single'; return this; }
  maybeSingle() { this.mode = 'maybe'; return this; }
  abortSignal() { return this; }
  then(resolve, reject) { return Promise.resolve().then(() => this.run()).then(resolve, reject); }

  run() {
    const t = tables();
    const all = (t[this.table] ??= []);
    const match = (r) => this.preds.every((p) => p(r));
    let rows;
    if (this.op === 'insert' || this.op === 'upsert') {
      rows = this.payload.map((p) => defaults(this.table, p));
      all.push(...rows);
    } else if (this.op === 'update') {
      rows = visible(this.table, all).filter(match);
      for (const r of rows) {
        Object.assign(r, this.payload, { updated_at: now() });
        if (this.table === 'listings' && this.payload.status === 'published' && r.hazard_flag) r.status = 'pending_review';
      }
    } else if (this.op === 'delete') {
      rows = all.filter(match);
      t[this.table] = all.filter((r) => !rows.includes(r));
      return { data: null, error: null };
    } else {
      rows = visible(this.table, all).filter(match);
    }
    if (this.opts.head) return { data: null, count: rows.length, error: null };
    rows = rows.slice();
    for (const [c, asc] of [...this.sorts].reverse()) {
      rows.sort((a, b) => (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0) * (asc ? 1 : -1));
    }
    if (this.offset) rows = rows.slice(this.offset);
    if (this.max != null) rows = rows.slice(0, this.max);
    const data = rows.map((r) => embed(this.table, r));
    if (this.mode === 'single') return data.length ? { data: data[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'not found' } };
    if (this.mode === 'maybe') return { data: data[0] ?? null, error: null };
    return { data, count: data.length, error: null };
  }
}

function defaults(table, p) {
  const base = { id: newId(table), created_at: now(), updated_at: now(), ...p };
  if (table === 'messages') return { ...base, id: Date.now() + (seq += 1), sender_id: DEMO_USER_ID };
  if (table === 'listings') return { status: 'draft', hazard_flag: false, ai_confidence: null, lat: 25.7663, lon: -80.2006, ...base };
  return base;
}

// ---------- rpc ----------
const rpcs = {
  start_conversation({ p_listing_id }) {
    const t = tables();
    const l = t.listings.find((x) => x.id === p_listing_id);
    if (!l) return { error: { code: 'P0002', message: 'listing not available' } };
    if (l.business_id === 'b1') return { error: { code: '22023', message: 'this is your own listing' } };
    let c = t.conversations.find((x) => x.listing_id === p_listing_id && x.buyer_business_id === 'b1');
    if (!c) { c = { id: newId('conv'), listing_id: p_listing_id, buyer_business_id: 'b1', supplier_business_id: l.business_id, created_at: now() }; t.conversations.push(c); }
    return { data: c.id };
  },
  mark_conversation_read({ p_conversation_id }) {
    const t = tables();
    const r = t.conversation_reads.find((x) => x.conversation_id === p_conversation_id);
    if (r) r.last_read_at = now(); else t.conversation_reads.push({ conversation_id: p_conversation_id, last_read_at: now() });
    return { data: null };
  },
  my_listing_review_notes: () => ({ data: [] }),
  create_business: () => ({ data: 'b1' }),
  delete_my_account: () => ({ error: { code: '42501', message: 'super admin accounts cannot be deleted here' } }),
  flag_listing_hazard({ p_listing_id, p_reason }) {
    const t = tables();
    const l = t.listings.find((x) => x.id === p_listing_id);
    if (l) { l.hazard_flag = true; if (l.status === 'published') l.status = 'pending_review'; }
    t.audit_log.push({ target: p_listing_id, action: 'ai_hazard', detail: { reason: p_reason }, at: now() });
    return { data: null };
  },
  review_listing({ p_listing_id, p_decision, p_note }) {
    const t = tables();
    const l = t.listings.find((x) => x.id === p_listing_id && x.status === 'pending_review');
    if (!l) return { error: { code: 'P0002', message: 'listing is not waiting for review' } };
    l.status = p_decision === 'publish' ? 'published' : 'rejected';
    if (p_decision === 'publish') l.hazard_flag = false;
    t.audit_log.push({ target: p_listing_id, action: `review_${p_decision}`, detail: { note: p_note }, at: now() });
    return { data: l.status };
  },
  create_agent_proposal({ p_agent, p_request }) {
    const row = { id: newId('prop'), agent: p_agent, request: p_request, status: 'queued', error: null, commit_sha: null, diff: null, created_at: now(), updated_at: now() };
    tables().agent_proposals.push(row);
    return { data: row.id };
  },
  reject_agent_proposal({ p_id }) {
    const r = tables().agent_proposals.find((x) => x.id === p_id);
    if (r) { r.status = 'rejected'; r.updated_at = now(); }
    return { data: null };
  },
  approvals_used_this_month: () => ({ data: tables().agent_proposals.filter((p) => p.status === 'committed').length }),
};

// ---------- storage ----------
const uploads = new Map();
const drawn = new Map();
// blob: URLs, because the app's h() helper (rightly) refuses data: URLs in src.
function photoFor(path) {
  if (uploads.has(path)) return uploads.get(path);
  if (drawn.has(path)) return drawn.get(path);
  const [, listingId, file] = String(path).split('/');
  const l = tables().listings.find((x) => x.id === listingId);
  const dataUrl = demoPhoto(l?.title ?? 'Material photo', l?.category ?? 'other', parseInt(file, 10) || 1);
  const svg = decodeURIComponent(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  drawn.set(path, url);
  return url;
}
const storage = {
  from() {
    return {
      async createSignedUrls(paths) { return ok(paths.map((path) => ({ path, signedUrl: photoFor(path), error: null }))); },
      async createSignedUrl(path) { return ok({ signedUrl: photoFor(path) }); },
      async upload(path, file) {
        try { uploads.set(path, URL.createObjectURL(file)); } catch { /* not a Blob */ }
        return ok({ path });
      },
      async list(folder) {
        return ok([...uploads.keys()].filter((p) => p.startsWith(folder + '/')).map((p) => ({ name: p.slice(folder.length + 1) })));
      },
      async remove(paths) { for (const p of paths) uploads.delete(p); return ok([]); },
    };
  },
};

/** Exposed for the demo API handlers (demo/api.js). */
export const demoTables = tables;

export function createDemoClient() {
  return {
    auth,
    storage,
    from: (table) => new Query(table),
    rpc: async (name, args = {}) => {
      const fn = rpcs[name];
      const r = fn ? fn(args) : { data: null };
      return { data: r.data ?? null, error: r.error ?? null };
    },
  };
}
