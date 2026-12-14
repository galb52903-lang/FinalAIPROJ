// Listing data access (Dana). Runs under RLS with the user's JWT: anonymous visitors see only published
// listings; members see and change only their own business's. Errors carry .code (Postgres code):
//   '54000' + message starting 'listing_limit_new_account'  -> 5 listings a day for new accounts
//   '23514' a check failed (e.g. publishing without the not-hazardous declaration)
import { getClient } from '../supabase.js';
import { fail, myBusinessId, pick } from './business.js';

const LISTING_COLUMNS = 'id, business_id, status, category, subtype, title, description, condition, quantity, unit, weight_lbs, price, price_unit, warm_material, ai_confidence, hazard_flag, not_hazardous_declared, lat, lon, pickup_from, expires_at, created_at, updated_at';
const WITH_RELATIONS = `${LISTING_COLUMNS}, business:businesses(name, city, verification), photos:listing_photos(id, storage_path, position)`;
// Same columns as the UPDATE grant in migration 2. Anything else is silently not sent.
const UPDATABLE = ['status', 'category', 'subtype', 'title', 'description', 'condition', 'quantity', 'unit',
  'weight_lbs', 'price', 'price_unit', 'warm_material', 'ai_confidence', 'not_hazardous_declared',
  'lat', 'lon', 'pickup_from', 'expires_at'];

function sortPhotos(row) {
  if (row && Array.isArray(row.photos)) row.photos.sort((a, b) => a.position - b.position);
  return row;
}

/** Bounding box of radiusMi around a point (the exact haversine sort is done by the caller). */
function box({ lat, lon }, miles) {
  const dLat = miles / 69;
  const dLon = miles / (69 * Math.max(Math.cos((lat * Math.PI) / 180), 0.01));
  return { minLat: lat - dLat, maxLat: lat + dLat, minLon: lon - dLon, maxLon: lon + dLon };
}

/** Published listings only. near+radiusMi filters by bounding box. q matches title and description. */
export async function searchListings({ category, q, near, radiusMi, limit = 50 } = {}) {
  let query = getClient().from('listings').select(WITH_RELATIONS).eq('status', 'published');
  if (category) query = query.eq('category', category);
  const term = (q || '').replace(/[%_,()*\\]/g, ' ').trim();
  if (term) query = query.or(`title.ilike.%${term}%,description.ilike.%${term}%`);
  if (near && Number.isFinite(near.lat) && Number.isFinite(near.lon) && radiusMi > 0) {
    const b = box(near, radiusMi);
    query = query.gte('lat', b.minLat).lte('lat', b.maxLat).gte('lon', b.minLon).lte('lon', b.maxLon);
  }
  const { data, error } = await query.order('created_at', { ascending: false }).limit(Math.min(limit, 200));
  if (error) fail(error);
  return (data || []).map(sortPhotos);
}

/** One listing the caller may see (published, or their own), or null. */
export async function getListing(id) {
  const { data, error } = await getClient().from('listings').select(WITH_RELATIONS).eq('id', id).maybeSingle();
  if (error) fail(error);
  return sortPhotos(data) ?? null;
}

/** Signed URLs for photo paths (the browser creates them; no secret key, decision 0014). Returns [{ path, url|null }]. */
export async function photoUrls(paths, expiresIn = 3600) {
  if (!paths || !paths.length) return [];
  const { data, error } = await getClient().storage.from('listing-photos').createSignedUrls(paths, expiresIn);
  if (error) fail(error);
  return data.map((d) => ({ path: d.path, url: d.error ? null : d.signedUrl }));
}

/** A placeholder draft so photos have a folder <business_id>/<listing_id>/. Returns the new id. */
export async function createDraftListing() {
  const business_id = await myBusinessId();
  if (!business_id) { const e = new Error('add your business first'); e.code = '42501'; throw e; }
  const { data, error } = await getClient().from('listings').insert({
    business_id, status: 'draft', category: 'other', title: 'Untitled draft', quantity: 1, unit: 'each',
  }).select('id').single();
  if (error) fail(error);
  return data.id;
}

export async function updateListing(id, patch) {
  const { data, error } = await getClient().from('listings').update(pick(patch, UPDATABLE))
    .eq('id', id).select(LISTING_COLUMNS).maybeSingle();
  if (error) fail(error);
  if (!data) { const e = new Error('listing not found'); e.code = 'P0002'; throw e; }
  return data;
}

/**
 * Publish. The database decides the result: a flagged or queued listing becomes 'pending_review'.
 * Pass notHazardousDeclared: true when the supplier ticked the required checkbox in this step.
 */
export async function publishListing(id, { notHazardousDeclared } = {}) {
  const patch = { status: 'published' };
  if (notHazardousDeclared !== undefined) patch.not_hazardous_declared = !!notHazardousDeclared;
  const { data, error } = await getClient().from('listings').update(patch).eq('id', id).select('status').maybeSingle();
  if (error) fail(error);
  if (!data) { const e = new Error('listing not found'); e.code = 'P0002'; throw e; }
  return data.status; // 'published' | 'pending_review'
}

/** The caller's business's listings, newest first, any status. */
export async function myListings() {
  const businessId = await myBusinessId();
  if (!businessId) return [];
  const { data, error } = await getClient().from('listings').select(WITH_RELATIONS)
    .eq('business_id', businessId).order('created_at', { ascending: false });
  if (error) fail(error);
  return (data || []).map(sortPhotos);
}

/** Remove the storage files of listings (folder <businessId>/<listingId>/). Throws on a storage error. */
export async function removeListingFiles(businessId, listingIds) {
  const bucket = getClient().storage.from('listing-photos');
  for (const lid of listingIds) {
    const folder = `${businessId}/${lid}`;
    const { data: files, error } = await bucket.list(folder, { limit: 100 });
    if (error) fail(error);
    const names = (files || []).filter((f) => f.name).map((f) => `${folder}/${f.name}`);
    if (names.length) {
      const { error: rmError } = await bucket.remove(names);
      if (rmError) fail(rmError);
    }
  }
}

/** Delete a listing, its photo rows (cascade) and its files. */
export async function deleteListing(id) {
  const listing = await getListing(id);
  if (listing) await removeListingFiles(listing.business_id, [id]);
  const { error } = await getClient().from('listings').delete().eq('id', id);
  if (error) fail(error);
}

/** Record uploaded files. Paths must be <business_id>/<listing_id>/<file> (policy-checked). Appends after existing photos. */
export async function addPhotoRows(listingId, paths) {
  const db = getClient();
  const { count, error: countError } = await db.from('listing_photos').select('id', { count: 'exact', head: true }).eq('listing_id', listingId);
  if (countError) fail(countError);
  const rows = paths.map((storage_path, i) => ({ listing_id: listingId, storage_path, position: Math.min((count || 0) + i, 9) }));
  const { data, error } = await db.from('listing_photos').insert(rows).select('id, storage_path, position');
  if (error) fail(error);
  return data;
}

/** AI hazard result: raises the flag (rpc flag_listing_hazard). Published listings go back to review. */
export async function flagListingHazard(listingId, reason) {
  const { error } = await getClient().rpc('flag_listing_hazard', { p_listing_id: listingId, p_reason: reason ?? null });
  if (error) fail(error);
}

/**
 * The reviewer's latest decision for each of my business's listings (rpc my_listing_review_notes).
 * Returns { [listing_id]: { decision: 'publish' | 'reject', note: string | null, decided_at: string } }.
 */
export async function myReviewNotes() {
  const { data, error } = await getClient().rpc('my_listing_review_notes');
  if (error) fail(error);
  const notes = {};
  for (const r of data || []) notes[r.listing_id] = { decision: r.decision, note: r.note, decided_at: r.decided_at };
  return notes;
}
