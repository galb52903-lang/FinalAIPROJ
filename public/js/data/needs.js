// Needs (buyer requests) data access (Dana). Own business only (RLS). Errors carry .code.
import { getClient } from '../supabase.js';
import { fail, myBusinessId, pick } from './business.js';

const COLUMNS = 'id, business_id, category, subtype, qty_min, qty_max, unit, max_distance_mi, budget, wanted_by, created_at';
const WRITABLE = ['category', 'subtype', 'qty_min', 'qty_max', 'unit', 'max_distance_mi', 'budget', 'wanted_by'];

export async function listMyNeeds() {
  const { data, error } = await getClient().from('needs').select(COLUMNS).order('created_at', { ascending: false });
  if (error) fail(error);
  return data || [];
}

export async function getNeed(id) {
  const { data, error } = await getClient().from('needs').select(COLUMNS).eq('id', id).maybeSingle();
  if (error) fail(error);
  return data ?? null;
}

/** f: category (required), subtype, qty_min, qty_max, unit, max_distance_mi, budget, wanted_by. Returns the new row. */
export async function createNeed(f) {
  const business_id = await myBusinessId();
  if (!business_id) { const e = new Error('add your business first'); e.code = '42501'; throw e; }
  const { data, error } = await getClient().from('needs').insert({ business_id, ...pick(f, WRITABLE) }).select(COLUMNS).single();
  if (error) fail(error);
  return data;
}

export async function updateNeed(id, patch) {
  const { data, error } = await getClient().from('needs').update(pick(patch, WRITABLE)).eq('id', id).select(COLUMNS).maybeSingle();
  if (error) fail(error);
  if (!data) { const e = new Error('need not found'); e.code = 'P0002'; throw e; }
  return data;
}

export async function deleteNeed(id) {
  const { error } = await getClient().from('needs').delete().eq('id', id);
  if (error) fail(error);
}
