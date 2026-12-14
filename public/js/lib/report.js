// Report a listing (Ruth). Inserts one row in listing_reports under RLS:
//   * the reporter must be signed in with a permanent account (policy "report a published listing"),
//   * the listing must be published,
//   * one report per user per listing (unique (listing_id, reporter_id)).
// Three reports from different users move the listing to pending_review (trigger, docs/06).
// Since migration 20261215120100_review_fixes a before-insert trigger also refuses:
//   42501 'report_own_listing: …'  a report on your own business's listing
//   54000 'report_limit_daily: …'  more than 10 reports in 24 hours
//
// openReportSheet() loads the UI modules lazily, so the pure parts below are testable under node --test.

export const REPORT_REASONS = Object.freeze([
  { value: 'hazardous', label: 'Hazardous or regulated waste' },
  { value: 'prohibited', label: 'Prohibited item (see the listing policy)' },
  { value: 'fake', label: 'Fake or misleading' },
  { value: 'spam', label: 'Spam' },
  { value: 'other', label: 'Something else' },
]);
export const REPORT_NOTE_MAX = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const REPORT_COPY = Object.freeze({
  title: 'Report listing',
  intro: 'Tell us what looks wrong. Reports are private: the supplier does not see who sent them.',
  noteLabel: 'Details (optional)',
  noteLabelRequired: 'Details (required)',
  noteHint: 'For example, what you saw in the photos. Up to 500 characters.',
  submit: 'Send report',
  thanks: 'Thanks. We’ll take a look.',
  signIn: 'Sign in to report a listing.',
});

/** Pure: { ok: true, value: { reason, note } } or { ok: false, field, message }. */
export function validateReport({ reason, note } = {}) {
  if (!REPORT_REASONS.some((r) => r.value === reason)) return { ok: false, field: 'reason', message: 'Choose a reason.' };
  const n = (note ?? '').toString().trim();
  if (n.length > REPORT_NOTE_MAX) return { ok: false, field: 'note', message: `Keep details under ${REPORT_NOTE_MAX} characters.` };
  if (reason === 'other' && !n) return { ok: false, field: 'note', message: 'Add a few words about what is wrong.' };
  return { ok: true, value: { reason, note: n || null } };
}

/** Pure: the error kind from a Postgres code and message (the trigger's message prefix decides 42501 and 54000). */
export function reportErrorKind(code, message = '') {
  const m = String(message ?? '');
  if (code === '42501' && m.startsWith('report_own_listing')) return 'own_listing';
  if (code === '54000' && m.startsWith('report_limit_daily')) return 'daily_limit';
  return code;
}

/** Pure: a plain message for a database or network error. Database wording is never shown. */
export function reportErrorMessage(code, message) {
  switch (reportErrorKind(code, message)) {
    case 'own_listing': return 'You can’t report your own listing. To change or remove it, open My listings.';
    case 'daily_limit': return 'You’ve sent the most reports allowed for today. Thanks for helping. You can send more tomorrow.';
    case '23505': return 'You already reported this listing. Thanks, it’s with our team.';
    case '42501': return 'This listing can’t be reported right now. It may already be under review.';
    case '23503': return 'This listing is no longer available.';
    case 'offline': return 'You’re offline. Connect and try again.';
    case 'sign_in_required': return REPORT_COPY.signIn;
    default: return 'We couldn’t send your report. Try again.';
  }
}

async function resolveClient(client) {
  if (client) return client;
  const { getClient } = await import('../supabase.js');
  return getClient();
}

/** Insert the report. Returns { ok: true } or { ok: false, code, field?, message }. Never throws. */
export async function submitReport({ listingId, reason, note, client, online = globalThis.navigator?.onLine ?? true } = {}) {
  if (!UUID.test(String(listingId ?? ''))) return { ok: false, code: 'bad_request', message: 'This listing is no longer available.' };
  const v = validateReport({ reason, note });
  if (!v.ok) return { ok: false, code: 'invalid', field: v.field, message: v.message };
  if (!online) return { ok: false, code: 'offline', message: reportErrorMessage('offline') };
  try {
    const sb = await resolveClient(client);
    // reporter_id is set by the column default (auth.uid()) and checked by the policy; never sent.
    const { error } = await sb.from('listing_reports').insert({ listing_id: listingId, reason: v.value.reason, note: v.value.note });
    if (error) {
      const kind = reportErrorKind(error.code, error.message);
      return { ok: false, code: kind || 'unknown', message: reportErrorMessage(error.code, error.message) };
    }
    return { ok: true };
  } catch {
    return { ok: false, code: 'unknown', message: reportErrorMessage('unknown') };
  }
}

/**
 * Open the report sheet for a listing. Asks the visitor to sign in first.
 * Resolves true when a report was sent, false otherwise.
 */
export async function openReportSheet(listingId) {
  const [{ h, field, select, button, openSheet, showToast, banner }, auth] = await Promise.all([
    import('../ui/components.js'),
    import('../auth.js'),
  ]);

  let session = await auth.getSession();
  if (!session) {
    const { openSignInSheet } = await import('../pages/sign-in-sheet.js');
    const signedIn = await openSignInSheet({ mode: 'login', next: globalThis.location?.pathname || '/', reason: REPORT_COPY.signIn });
    if (!signedIn) return false;
    session = await auth.getSession();
    if (!session) return false;
  }

  return new Promise((resolve) => {
    let sent = false;
    const reasonSel = select({ label: 'What’s wrong?', options: [{ value: '', label: 'Choose a reason' }, ...REPORT_REASONS], required: true });
    const note = field({ label: REPORT_COPY.noteLabel, type: 'textarea', hint: REPORT_COPY.noteHint, attrs: { maxlength: REPORT_NOTE_MAX } });
    const status = h('div', { 'aria-live': 'polite' });
    const submit = button({ label: REPORT_COPY.submit, type: 'submit', full: true });
    const form = h('form', { class: 'stack report-form', novalidate: true },
      h('p', { class: 'text-secondary' }, REPORT_COPY.intro),
      reasonSel, note, status, submit,
      h('p', { class: 'text-footnote text-secondary' },
        // A new tab, so the report being written in this sheet is not lost.
        h('a', { href: '/policy', target: '_blank', rel: 'noopener noreferrer' }, 'Read the listing policy',
          h('span', { class: 'visually-hidden' }, ' (opens in a new tab)'))));

    // "Something else" makes the details required: say so in the label, not only in the error.
    const noteLabel = note.querySelector('label');
    const syncNoteLabel = () => {
      const required = reasonSel.value() === 'other';
      noteLabel.textContent = required ? REPORT_COPY.noteLabelRequired : REPORT_COPY.noteLabel;
      note.input.required = required;
      if (required) note.input.setAttribute('aria-required', 'true'); else note.input.removeAttribute('aria-required');
    };
    reasonSel.input.addEventListener('change', syncNoteLabel);

    const sheet = openSheet({ title: REPORT_COPY.title, content: form, onClose: () => resolve(sent) });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (submit.getAttribute('aria-busy') === 'true') return;
      status.replaceChildren();
      note.setError(null);
      submit.setLoading(true);
      const result = await submitReport({ listingId, reason: reasonSel.value(), note: note.value() });
      submit.setLoading(false);
      if (result.ok) {
        sent = true;
        sheet.close();
        showToast(REPORT_COPY.thanks, { tone: 'success' });
        return;
      }
      if (result.field === 'note') { note.setError(result.message); note.input.focus(); return; }
      if (result.field === 'reason') reasonSel.input.focus();
      status.replaceChildren(banner(result.message, { tone: 'danger', role: 'alert' }));
    });
  });
}
