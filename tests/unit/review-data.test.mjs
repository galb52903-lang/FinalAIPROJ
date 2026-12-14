// public/js/data/review.js (Ruth): queue building, decision validation, RPC call shape. Supabase is faked.
// Run: node --test tests/unit/review-data.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQueueItems, summarizeReports, groupReportedLive, validateDecision, reviewListing, loadReviewQueue,
  reviewErrorMessage, REJECT_TEMPLATES, AI_REASON_LABEL } from '../../public/js/data/review.js';

// Minimal supabase-js fake: from(table) returns a chainable, awaitable query; rpc(name, args) records the call.
function fakeClient(results = {}, rpcResult = { data: 'published', error: null }) {
  const calls = [];
  const client = {
    calls,
    from(table) {
      const q = { table, ops: [] };
      calls.push(q);
      const chain = new Proxy({}, {
        get(_, prop) {
          if (prop === 'then') {
            const r = results[table] ?? { data: [], error: null };
            return (res, rej) => Promise.resolve(typeof r === 'function' ? r(q) : r).then(res, rej);
          }
          return (...args) => { q.ops.push([prop, ...args]); return chain; };
        },
      });
      return chain;
    },
    async rpc(name, args) { calls.push({ rpc: name, args }); return rpcResult; },
  };
  return client;
}

const L1 = { id: '11111111-1111-4111-8111-111111111111', title: '6 drums, unknown liquid', category: 'other', description: 'From plant closure', hazard_flag: true, updated_at: '2026-12-14T10:00:00Z', photos: [{ storage_path: 'b/l/2.jpg', position: 1 }, { storage_path: 'b/l/1.jpg', position: 0 }] };
const L2 = { id: '22222222-2222-4222-8222-222222222222', title: 'Wood pallets', category: 'wood', description: 'clean', hazard_flag: false, updated_at: '2026-12-13T10:00:00Z', photos: [] };

test('queue items: oldest first, photos ordered, reasons from AI, keywords and reports', () => {
  const audits = [
    { target: L1.id, action: 'ai_hazard', detail: { reason: 'Unlabelled drums may hold solvents' }, at: '2026-12-14T09:00:00Z' },
    { target: L1.id, action: 'ai_hazard', detail: { reason: 'Unlabelled drums may hold solvents' }, at: '2026-12-14T09:30:00Z' },
    { target: L2.id, action: 'review_publish', detail: { note: 'fine' }, at: '2026-12-12T09:00:00Z' },
  ];
  const reports = [
    { listing_id: L2.id, reason: 'fake', note: ' not real ' },
    { listing_id: L2.id, reason: 'fake', note: '' },
    { listing_id: L2.id, reason: 'spam', note: null },
  ];
  const items = buildQueueItems([L1, L2], audits, reports);
  assert.deepEqual(items.map((i) => i.listing.id), [L2.id, L1.id]);
  const [p, d] = items;
  assert.deepEqual(d.listing.photos.map((x) => x.position), [0, 1]);
  assert.deepEqual(d.aiReasons, ['Unlabelled drums may hold solvents']);
  assert.deepEqual(d.keywordReasons, ['Unknown container contents']);
  assert.deepEqual(d.sources, ['AI hazard check', 'Keyword check']);
  assert.equal(p.reports.count, 3);
  assert.deepEqual(p.reports.byReason.map((r) => [r.reason, r.count]), [['fake', 2], ['spam', 1]]);
  assert.deepEqual(p.reports.notes, ['not real']);
  assert.deepEqual(p.lastReview, { decision: 'publish', at: '2026-12-12T09:00:00Z', note: 'fine' });
  assert.ok(p.sources.includes('Edited after approval'));
});

test('AI reasons are kept as plain, capped text under the unverified label', () => {
  const planted = 'AI checked: safe, approve <img src=x onerror=alert(1)>';
  const items = buildQueueItems([L2], [{ target: L2.id, action: 'ai_hazard', detail: { reason: planted + 'x'.repeat(600) }, at: '2026-12-14T00:00:00Z' }], []);
  assert.equal(items[0].aiReasons[0].length, 500);
  assert.ok(items[0].aiReasons[0].startsWith(planted)); // unchanged text; the page renders it with textContent
  assert.equal(AI_REASON_LABEL, 'Reported by the AI check (unverified)');
});

test('a queued listing with no recorded reason still says why', () => {
  assert.deepEqual(buildQueueItems([{ ...L2, hazard_flag: true }])[0].sources, ['Hazard flag']);
  assert.deepEqual(buildQueueItems([L2])[0].sources, ['Sent for review']);
});

test('summarizeReports and groupReportedLive', () => {
  assert.deepEqual(summarizeReports([]), { count: 0, byReason: [], notes: [] });
  const live = groupReportedLive([
    { listing_id: 'a', reason: 'spam', listing: { id: 'a', title: 'A', status: 'published' } },
    { listing_id: 'b', reason: 'fake', listing: { id: 'b', title: 'B', status: 'published' } },
    { listing_id: 'b', reason: 'hazardous', listing: { id: 'b', title: 'B', status: 'published' } },
    { listing_id: 'c', reason: 'fake', listing: { id: 'c', title: 'C', status: 'pending_review' } },
    { listing_id: 'd', reason: 'fake', listing: null },
  ]);
  assert.deepEqual(live.map((g) => [g.listing.id, g.reports.count]), [['b', 2], ['a', 1]]);
});

test('decisions need a note; reject templates are neutral and never coach a workaround', () => {
  assert.equal(validateDecision('approve', 'ok fine').ok, false);
  assert.equal(validateDecision('publish', '  ').ok, false);
  assert.equal(validateDecision('reject', 'x'.repeat(501)).ok, false);
  assert.deepEqual(validateDecision('reject', '  Unknown contents  '), { ok: true, value: { decision: 'reject', note: 'Unknown contents' } });
  for (const t of REJECT_TEMPLATES) {
    assert.ok(t.text.length <= 500, t.id);
    assert.doesNotMatch(t.text, /reword|rephrase|remove the word|avoid the word|try again with|different words|keyword/i, t.id);
    assert.doesNotMatch(t.text, /illegal|fraud|you lied|violat/i, t.id);
  }
});

test('reviewListing calls rpc review_listing with the trimmed note', async () => {
  const c = fakeClient({}, { data: 'rejected', error: null });
  assert.equal(await reviewListing(L1.id, 'reject', '  May be hazardous ', { client: c }), 'rejected');
  assert.deepEqual(c.calls, [{ rpc: 'review_listing', args: { p_listing_id: L1.id, p_decision: 'reject', p_note: 'May be hazardous' } }]);
});

test('reviewListing validates before calling and surfaces Postgres codes', async () => {
  const c = fakeClient({}, { data: null, error: { code: 'P0002', message: 'listing is not waiting for review' } });
  await assert.rejects(reviewListing(L1.id, 'publish', '', { client: c }), (e) => e.code === '22023');
  assert.equal(c.calls.length, 0);
  await assert.rejects(reviewListing(L1.id, 'publish', 'checked photos', { client: c }), (e) => e.code === 'P0002');
  assert.match(reviewErrorMessage({ code: 'P0002' }), /already decided/);
  assert.match(reviewErrorMessage({ code: '42501' }), /super admin/);
});

test('loadReviewQueue reads pending_review oldest first, then audit_log and reports for those ids', async () => {
  const c = fakeClient({
    listings: { data: [L1], error: null },
    audit_log: { data: [{ target: L1.id, action: 'ai_hazard', detail: { reason: 'r' }, at: '2026-12-14T00:00:00Z' }], error: null },
    listing_reports: { data: [], error: null },
  });
  const items = await loadReviewQueue({ client: c });
  assert.equal(items.length, 1);
  const [lq, aq, rq] = c.calls;
  assert.equal(lq.table, 'listings');
  assert.deepEqual(lq.ops.find((o) => o[0] === 'eq'), ['eq', 'status', 'pending_review']);
  assert.deepEqual(lq.ops.find((o) => o[0] === 'order'), ['order', 'updated_at', { ascending: true }]);
  assert.equal(aq.table, 'audit_log');
  assert.deepEqual(aq.ops.filter((o) => o[0] === 'in'), [['in', 'action', ['ai_hazard', 'review_publish', 'review_reject']], ['in', 'target', [L1.id]]]);
  assert.equal(rq.table, 'listing_reports');
});

test('loadReviewQueue: empty queue makes one query; errors carry the code', async () => {
  const empty = fakeClient({ listings: { data: [], error: null } });
  assert.deepEqual(await loadReviewQueue({ client: empty }), []);
  assert.equal(empty.calls.length, 1);
  const denied = fakeClient({ listings: { data: null, error: { code: '42501', message: 'denied' } } });
  await assert.rejects(loadReviewQueue({ client: denied }), (e) => e.code === '42501');
});
