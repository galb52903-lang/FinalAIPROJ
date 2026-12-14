// Browser side of photo-to-listing (Iris). Calls POST /api/identify-material and turns every outcome into
// one of four statuses the Sell page can show. The AI only drafts: the supplier confirms every field.
//
// Hazards: the FUNCTION raises the flag in the database (rpc flag_listing_hazard, as the user) before it
// answers, so the browser does not call flagListingHazard and never sees the model's hazard reason.
// reviewStatus 'pending_review' means "a reviewer checks this listing before it goes live".
//
// Returns
//   { status: 'ok', draft, reviewStatus: 'draft' | 'pending_review', lowConfidence }
//   { status: 'rate_limited' | 'unavailable' | 'error', message, resetsAt? }
// Copy below is a neutral default; Wren owns the final wording on the page.

export const MESSAGES = Object.freeze({
  rate_limited: 'You’ve used today’s AI drafts. Fill in the details yourself, or try again tomorrow.',
  unavailable: 'The AI is busy right now. Fill in the details yourself, or try again.',
  offline: 'You’re offline. Fill in the details yourself, or try again when you’re connected.',
  error: 'We couldn’t draft this listing. Fill in the details yourself.',
});

/** Checks the 200 body has the fields the form needs; anything else is treated as an error. */
export function isDraftResponse(body) {
  const d = body?.draft;
  return !!d && typeof d === 'object' && typeof d.title === 'string' && typeof d.category === 'string'
    && Array.isArray(d.questions) && Array.isArray(d.uncertain_fields)
    && (body.status === 'draft' || body.status === 'pending_review') && typeof body.lowConfidence === 'boolean';
}

export async function identifyMaterial({ listingId, photoPaths, note = '' }, deps = {}) {
  const apiFetch = deps.apiFetch ?? (await import('../api.js')).apiFetch;
  try {
    const body = await apiFetch('/api/identify-material', {
      method: 'POST',
      body: { listing_id: listingId, photo_paths: photoPaths, note: String(note || '').slice(0, 500) },
      signal: deps.signal,
    });
    if (!isDraftResponse(body)) return { status: 'error', message: MESSAGES.error };
    return { status: 'ok', draft: body.draft, reviewStatus: body.status, lowConfidence: body.lowConfidence };
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    if (err?.code === 'offline') return { status: 'unavailable', message: MESSAGES.offline };
    if (err?.status === 429) return { status: 'rate_limited', message: MESSAGES.rate_limited, resetsAt: err.body?.resets_at ?? null };
    if (err?.status === 503 || err?.status === 502) return { status: 'unavailable', message: MESSAGES.unavailable };
    // 400/403/404: show the server's plain message when it sent one (e.g. "A photo could not be found").
    return { status: 'error', message: (err?.body?.message && String(err.body.message)) || MESSAGES.error };
  }
}
