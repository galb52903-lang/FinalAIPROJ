// Business data access (Dana). RLS does the access control; every function returns data or throws an
// Error with .code set to the Postgres code (e.g. '23505' one business per user, '42501').
// Account deletion order is documented in supabase/migrations/20261214130000_delete_my_account.sql.
import { getClient } from '../supabase.js';

export function fail(error) {
  const e = new Error(error.message || 'request failed');
  e.code = error.code || 'unknown';
  throw e;
}

/** The signed-in user's id (from the local session, no network call), or null. */
export async function currentUserId() {
  const { data } = await getClient().auth.getSession();
  return data?.session?.user?.id ?? null;
}

/** profiles.business_id of the signed-in user, or null. */
export async function myBusinessId() {
  const uid = await currentUserId();
  if (!uid) return null;
  const { data, error } = await getClient().from('profiles').select('business_id').eq('id', uid).maybeSingle();
  if (error) fail(error);
  return data?.business_id ?? null;
}

export async function createBusiness({ name, city, zip, email, phone }) {
  const { data, error } = await getClient().rpc('create_business', {
    p_name: name, p_city: city ?? null, p_zip: zip ?? null,
    p_contact_email: email ?? null, p_contact_phone: phone ?? null,
  });
  if (error) fail(error);
  return data; // the new business id
}

/** The caller's business with its contact row: { id, name, city, zip, lat, lon, verification, contact } or null. */
export async function getMyBusiness() {
  const id = await myBusinessId();
  if (!id) return null;
  const { data, error } = await getClient().from('businesses')
    .select('id, name, city, zip, lat, lon, verification, verified_at, created_at').eq('id', id).maybeSingle();
  if (error) fail(error);
  if (!data) return null;
  return { ...data, contact: await getContacts(id) };
}

/** patch: name, city, zip, lat, lon (businesses) and email, phone (business_contacts). */
export async function updateMyBusiness(patch) {
  const id = await myBusinessId();
  if (!id) { const e = new Error('no business'); e.code = '42501'; throw e; }
  const b = pick(patch, ['name', 'city', 'zip', 'lat', 'lon']);
  const c = pick(patch, ['email', 'phone']);
  const db = getClient();
  if (Object.keys(b).length) {
    const { error } = await db.from('businesses').update(b).eq('id', id);
    if (error) fail(error);
  }
  if (Object.keys(c).length) {
    const { error } = await db.from('business_contacts').update({ ...c, updated_at: new Date().toISOString() }).eq('business_id', id);
    if (error) fail(error);
  }
  return getMyBusiness();
}

/** Contact details: signed-in users only (RLS). Returns { email, phone } or null. */
export async function getContacts(businessId) {
  const { data, error } = await getClient().from('business_contacts')
    .select('email, phone').eq('business_id', businessId).maybeSingle();
  if (error) fail(error);
  return data ?? null;
}

/**
 * Delete the signed-in user's account. Steps: remove every photo file of the caller's listings (storage
 * objects cannot be removed from SQL), call rpc delete_my_account(), sign out.
 * Throws with code '55000' if files remain, '42501' for a super admin.
 */
export async function deleteMyAccount() {
  const db = getClient();
  const businessId = await myBusinessId();
  if (businessId) {
    const { data: rows, error } = await db.from('listings').select('id').eq('business_id', businessId);
    if (error) fail(error);
    const { removeListingFiles } = await import('./listings.js');
    await removeListingFiles(businessId, (rows || []).map((r) => r.id));
  }
  const { data, error } = await db.rpc('delete_my_account');
  if (error) fail(error);
  await db.auth.signOut({ scope: 'local' });
  return data; // { listings_deleted, messages_anonymized, business_deleted }
}

export function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj && obj[k] !== undefined) out[k] = obj[k];
  return out;
}
