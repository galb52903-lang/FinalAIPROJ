// Review queue data (Ruth). Super admin only: RLS ("admins read all listings", "admins read all reports",
// "admins read audit log") lets a super_admin read these rows. Decisions go through rpc review_listing,
// which checks is_super_admin() and writes audit_log (decision 0004). The client-side role check is UX only.
//
// Errors are thrown as Error with .code (the Postgres code), like the other data modules.
// Every function takes an optional { client } so tests can pass a fake supabase-js client.

import { prescreenReasons, listingText } from '../lib/prescreen.js';

export const AI_REASON_LABEL = 'Reported by the AI check (unverified)';
export const NOTE_MIN = 3;
export const NOTE_MAX = 500;
const QUEUE_LIMIT = 100;

const QUEUE_COLUMNS = 'id, business_id, status, category, subtype, title, description, condition, quantity, unit, '
  + 'hazard_flag, created_at, updated_at, business:businesses(name, city, verification), '
  + 'photos:listing_photos(id, storage_path, position)';

/** Report reasons as stored in listing_reports.reason (check constraint), with admin-facing labels. */
export const REPORT_REASON_LABELS = Object.freeze({
  hazardous: 'Hazardous or regulated waste',
  prohibited: 'Prohibited item',
  fake: 'Fake or misleading',
  spam: 'Spam',
  other: 'Something else',
});

/**
 * Rejection reasons the admin can start from. Written for the supplier: plain, neutral, no accusation,
 * and never a hint about how to reword a listing to get past the check.
 */
export const REJECT_TEMPLATES = Object.freeze([
  { id: 'hazardous', label: 'May be hazardous or universal waste', text: 'This material may be hazardous or universal waste, which Circlo cannot list. A licensed hazardous-waste or universal-waste recycler can help.' },
  { id: 'unknown', label: 'Contents cannot be confirmed', text: 'We could not confirm what this material or container holds, so we cannot list it. See the Circlo listing policy for what can be listed.' },
  { id: 'asbestos', label: 'May contain asbestos or lead paint', text: 'This material may contain asbestos or lead paint, which cannot be confirmed from photos, so we cannot list it.' },
  { id: 'treated', label: 'Treated wood', text: 'Treated wood of this kind cannot be listed on Circlo because its reuse is restricted in many places.' },
  { id: 'electronics', label: 'Electronics', text: 'Electronics cannot be listed on Circlo. A certified e-waste recycler can take them.' },
  { id: 'misleading', label: 'Fake or misleading', text: 'This listing does not match the photos or describes material that is not available, so we removed it.' },
  { id: 'other', label: 'Other (write your own)', text: '' },
]);

async function resolveClient(client) {
  if (client) return client;
  const { getClient } = await import('../supabase.js');
  return getClient();
}

function fail(error) {
  const e = new Error(error?.message || 'request failed');
  e.code = error?.code || 'unknown';
  throw e;
}

const text = (v) => (v === null || v === undefined ? '' : String(v));

/**
 * Pure: turn the three result sets into queue items, oldest first.
 * listings: rows with status pending_review; audits: audit_log rows for those ids; reports: listing_reports rows.
 */
export function buildQueueItems(listings = [], audits = [], reports = []) {
  const byTarget = new Map();
  for (const a of audits || []) {
    if (!byTarget.has(a.target)) byTarget.set(a.target, []);
    byTarget.get(a.target).push(a);
  }
  const reportsBy = new Map();
  for (const r of reports || []) {
    if (!reportsBy.has(r.listing_id)) reportsBy.set(r.listing_id, []);
    reportsBy.get(r.listing_id).push(r);
  }

  return (listings || [])
    .map((listing) => {
      const logs = (byTarget.get(listing.id) || []).slice().sort((a, b) => text(b.at).localeCompare(text(a.at)));
      // AI reasons: untrusted text. A member can call flag_listing_hazard with any reason, and model output
      // can be steered by a photo. The page shows it as plain text under AI_REASON_LABEL, never as a verdict.
      const aiReasons = [...new Set(logs.filter((a) => a.action === 'ai_hazard')
        .map((a) => text(a.detail?.reason).trim().slice(0, NOTE_MAX)).filter(Boolean))];
      const aiFlagged = logs.some((a) => a.action === 'ai_hazard');
      const lastReview = logs.find((a) => a.action === 'review_publish' || a.action === 'review_reject') || null;
      const keywordReasons = prescreenReasons(listingText(listing));
      const rep = summarizeReports(reportsBy.get(listing.id) || []);

      const sources = [];
      if (aiFlagged) sources.push('AI hazard check');
      if (keywordReasons.length) sources.push('Keyword check');
      if (rep.count) sources.push(`${rep.count} ${rep.count === 1 ? 'report' : 'reports'}`);
      if (lastReview) sources.push(lastReview.action === 'review_publish' ? 'Edited after approval' : 'Edited after rejection');
      if (!sources.length) sources.push(listing.hazard_flag ? 'Hazard flag' : 'Sent for review');

      const photos = (listing.photos || []).slice().sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
      return {
        listing: { ...listing, photos },
        aiReasons,
        keywordReasons,
        reports: rep,
        lastReview: lastReview ? { decision: lastReview.action.replace('review_', ''), at: lastReview.at, note: text(lastReview.detail?.note) } : null,
        sources,
        waitingSince: listing.updated_at || listing.created_at,
      };
    })
    .sort((a, b) => text(a.waitingSince).localeCompare(text(b.waitingSince)));
}

/** Pure: { count, byReason: [{ reason, label, count }], notes: [string] } */
export function summarizeReports(rows = []) {
  const counts = new Map();
  const notes = [];
  for (const r of rows) {
    counts.set(r.reason, (counts.get(r.reason) || 0) + 1);
    const n = text(r.note).trim();
    if (n) notes.push(n.slice(0, NOTE_MAX));
  }
  const byReason = [...counts.entries()]
    .map(([reason, count]) => ({ reason, label: REPORT_REASON_LABELS[reason] || 'Other', count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return { count: rows.length, byReason, notes };
}

/** Listings waiting for review, with why each is there. Oldest first. */
export async function loadReviewQueue({ client } = {}) {
  const sb = await resolveClient(client);
  const { data: listings, error } = await sb.from('listings').select(QUEUE_COLUMNS)
    .eq('status', 'pending_review').order('updated_at', { ascending: true }).limit(QUEUE_LIMIT);
  if (error) fail(error);
  if (!listings || !listings.length) return [];
  const ids = listings.map((l) => l.id);
  const [audits, reports] = await Promise.all([
    sb.from('audit_log').select('target, action, detail, at')
      .in('action', ['ai_hazard', 'review_publish', 'review_reject']).in('target', ids)
      .order('at', { ascending: false }).limit(1000),
    sb.from('listing_reports').select('listing_id, reason, note, created_at')
      .in('listing_id', ids).order('created_at', { ascending: true }).limit(1000),
  ]);
  if (audits.error) fail(audits.error);
  if (reports.error) fail(reports.error);
  return buildQueueItems(listings, audits.data || [], reports.data || []);
}

/**
 * Published listings with one or two reports (three move a listing to review automatically).
 * Read-only: review_listing only acts on pending_review listings.
 */
export async function loadReportedLive({ client } = {}) {
  const sb = await resolveClient(client);
  const { data, error } = await sb.from('listing_reports')
    .select('listing_id, reason, note, created_at, listing:listings(id, title, status)')
    .order('created_at', { ascending: false }).limit(500);
  if (error) fail(error);
  return groupReportedLive(data || []);
}

/** Pure: group report rows by listing, keep the ones still published, most reported first. */
export function groupReportedLive(rows = []) {
  const groups = new Map();
  for (const r of rows) {
    if (!r.listing || r.listing.status !== 'published') continue;
    if (!groups.has(r.listing_id)) groups.set(r.listing_id, { listing: r.listing, rows: [] });
    groups.get(r.listing_id).rows.push(r);
  }
  return [...groups.values()]
    .map((g) => ({ listing: g.listing, reports: summarizeReports(g.rows) }))
    .sort((a, b) => b.reports.count - a.reports.count);
}

/** Pure: check a decision before it is sent. Returns { ok, message?, value? }. */
export function validateDecision(decision, note) {
  if (decision !== 'publish' && decision !== 'reject') return { ok: false, message: 'Choose Publish or Reject.' };
  const n = text(note).trim();
  if (n.length < NOTE_MIN) {
    return { ok: false, message: decision === 'reject' ? 'Add a reason for the supplier.' : 'Add a short note for the log.' };
  }
  if (n.length > NOTE_MAX) return { ok: false, message: `Keep it under ${NOTE_MAX} characters.` };
  return { ok: true, value: { decision, note: n } };
}

/** Publish or reject one queued listing. Returns the new status ('published' | 'rejected'). */
export async function reviewListing(listingId, decision, note, { client } = {}) {
  const v = validateDecision(decision, note);
  if (!v.ok) { const e = new Error(v.message); e.code = '22023'; throw e; }
  const sb = await resolveClient(client);
  const { data, error } = await sb.rpc('review_listing', {
    p_listing_id: listingId, p_decision: v.value.decision, p_note: v.value.note,
  });
  if (error) fail(error);
  return data;
}

/** Plain message for a failed decision or load. */
export function reviewErrorMessage(err) {
  switch (err?.code) {
    case 'P0002': return 'This listing was already decided or changed. The queue has been refreshed.';
    case '42501': return 'Only a super admin can review listings.';
    case '22023': return err.message || 'Check the decision and note.';
    case 'offline': return 'You’re offline. Connect and try again.';
    default: return 'Something went wrong. Check your connection and try again.';
  }
}
