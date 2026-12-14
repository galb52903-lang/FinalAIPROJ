// public/js/lib/report.js (Ruth): validation, insert shape, error messages. Supabase is faked.
// Run: node --test tests/unit/report.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateReport, submitReport, reportErrorMessage, REPORT_REASONS } from '../../public/js/lib/report.js';

const ID = '11111111-1111-4111-8111-111111111111';
function fakeClient(result = { error: null }) {
  const inserts = [];
  return { inserts, from(table) { return { insert: async (row) => { inserts.push({ table, row }); return typeof result === 'function' ? result() : result; } }; } };
}

test('reasons match the listing_reports check constraint', () => {
  assert.deepEqual(REPORT_REASONS.map((r) => r.value), ['hazardous', 'prohibited', 'fake', 'spam', 'other']);
});

test('validateReport', () => {
  assert.equal(validateReport({ reason: '' }).field, 'reason');
  assert.equal(validateReport({ reason: 'drop table' }).field, 'reason');
  assert.equal(validateReport({ reason: 'other', note: '  ' }).field, 'note');
  assert.equal(validateReport({ reason: 'spam', note: 'x'.repeat(501) }).field, 'note');
  assert.deepEqual(validateReport({ reason: 'hazardous', note: '  smells of solvent ' }), { ok: true, value: { reason: 'hazardous', note: 'smells of solvent' } });
  assert.deepEqual(validateReport({ reason: 'fake' }), { ok: true, value: { reason: 'fake', note: null } });
});

test('submitReport inserts listing_id, reason and note only (reporter_id comes from auth.uid())', async () => {
  const c = fakeClient();
  assert.deepEqual(await submitReport({ listingId: ID, reason: 'hazardous', note: 'drums', client: c, online: true }), { ok: true });
  assert.deepEqual(c.inserts, [{ table: 'listing_reports', row: { listing_id: ID, reason: 'hazardous', note: 'drums' } }]);
});

test('submitReport refuses bad input and offline without a request', async () => {
  const c = fakeClient();
  assert.equal((await submitReport({ listingId: 'not-a-uuid', reason: 'spam', client: c })).code, 'bad_request');
  assert.equal((await submitReport({ listingId: ID, reason: 'nope', client: c })).field, 'reason');
  assert.equal((await submitReport({ listingId: ID, reason: 'spam', client: c, online: false })).code, 'offline');
  assert.equal(c.inserts.length, 0);
});

test('database errors become plain messages; a throw never escapes', async () => {
  const dup = await submitReport({ listingId: ID, reason: 'spam', client: fakeClient({ error: { code: '23505', message: 'duplicate key' } }), online: true });
  assert.deepEqual([dup.ok, dup.code], [false, '23505']);
  assert.match(dup.message, /already reported/);
  const rls = await submitReport({ listingId: ID, reason: 'spam', client: fakeClient({ error: { code: '42501', message: 'new row violates row-level security policy' } }), online: true });
  assert.match(rls.message, /can’t be reported right now/);
  assert.doesNotMatch(rls.message, /row-level|policy/); // no database internals shown
  const boom = await submitReport({ listingId: ID, reason: 'spam', client: fakeClient(() => { throw new Error('network'); }), online: true });
  assert.equal(boom.code, 'unknown');
  assert.match(reportErrorMessage('whatever'), /couldn’t send/);
});

test('own listing (42501 report_own_listing) gets its own friendly message', async () => {
  const r = await submitReport({ listingId: ID, reason: 'fake', online: true,
    client: fakeClient({ error: { code: '42501', message: 'report_own_listing: you cannot report your own listing' } }) });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'own_listing');
  assert.equal(r.message, 'You can’t report your own listing. To change or remove it, open My listings.');
  // A plain RLS refusal (same code, other message) keeps the generic text.
  assert.match(reportErrorMessage('42501', 'new row violates row-level security policy'), /can’t be reported right now/);
});

test('daily limit (54000 report_limit_daily) gets a friendly message, not database wording', async () => {
  const r = await submitReport({ listingId: ID, reason: 'spam', online: true,
    client: fakeClient({ error: { code: '54000', message: 'report_limit_daily: at most 10 reports a day' } }) });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'daily_limit');
  assert.match(r.message, /most reports allowed for today/);
  assert.doesNotMatch(r.message, /report_limit_daily|54000/);
  // 54000 without the prefix is not mistaken for the report limit.
  assert.match(reportErrorMessage('54000', 'something else'), /couldn’t send/);
});
