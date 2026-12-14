// POST /api/match (Milo). Ranks published listings for one of the caller's needs.
// Contract: docs/architecture-plan.md section 5. Reads only (at most 500 listings), so there is no usage counter.
// Every score is a pure function in _lib/scoring.mjs; weights come from data/match-weights.json.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { json, error, readJson, requireMethod, pgError } from './_lib/http.mjs';
import { rankMatches, co2eAvoided, priceInsight, seriesFor, warmKeyFor, assertWeights } from './_lib/scoring.mjs';

export const config = { path: '/api/match' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LISTINGS = 500;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const LISTING_COLUMNS = 'id, business_id, status, category, subtype, title, condition, quantity, unit, weight_lbs, price, price_unit, warm_material, hazard_flag, lat, lon, pickup_from, expires_at, created_at';

/**
 * Static data files (data/*.json), read from disk. netlify.toml ships them with `included_files = ["data/**"]`.
 * Looked up relative to this file (source layout), then the function root and the working directory (bundled layout).
 * Never read from public/data. Throws a plain Error if a file is missing or has the wrong shape.
 */
function dataDirs(env = process.env) {
  const dirs = [fileURLToPath(new URL('../../data/', import.meta.url))];
  if (env.LAMBDA_TASK_ROOT) dirs.push(join(env.LAMBDA_TASK_ROOT, 'data'));
  dirs.push(join(process.cwd(), 'data'));
  return dirs;
}

async function readData(name, dirs) {
  for (const dir of dirs) {
    let text;
    try { text = await readFile(join(dir, name), 'utf8'); } catch { continue; }
    try { return JSON.parse(text); } catch { throw new Error(`data/${name} is not valid JSON`); }
  }
  throw new Error(`data/${name} not found`);
}

export async function loadStaticData({ dirs = dataDirs() } = {}) {
  const [weights, warm, series] = await Promise.all([
    readData('match-weights.json', dirs), readData('warm-v16.json', dirs), readData('bls-series.json', dirs),
  ]);
  if (!weights?.weights) throw new Error('data/match-weights.json has no weights');
  if (!warm?.factors || typeof warm.factors !== 'object') throw new Error('data/warm-v16.json has no factors');
  if (!series?.materials || typeof series.materials !== 'object') throw new Error('data/bls-series.json has no materials');
  return { weights: weights.weights, warm: warm.factors, series };
}

function parseBody(body) {
  if (typeof body.need_id !== 'string' || !UUID.test(body.need_id)) return { problem: 'need_id must be a UUID.' };
  let limit = DEFAULT_LIMIT;
  if (body.limit !== undefined) {
    if (!Number.isInteger(body.limit) || body.limit < 1 || body.limit > MAX_LIMIT) return { problem: `limit must be a whole number from 1 to ${MAX_LIMIT}.` };
    limit = body.limit;
  }
  return { needId: body.need_id, limit };
}

/** makeMatch({ guard, loadData, now }) -> handler. Injected so tests need no Supabase. */
export function makeMatch({ guard, loadData = loadStaticData, now = () => new Date() }) {
  return async function handler(req) {
    const bad = requireMethod(req, 'POST');
    if (bad) return bad;
    const g = await guard(req, { role: 'user' });
    if (g.error) return g.error;
    const parsed = await readJson(req);
    if (parsed.error) return parsed.error;
    const p = parseBody(parsed.body);
    if (p.problem) return error(400, 'bad_request', p.problem);

    const db = g.supabase;
    try {
      // RLS: a caller sees only their own business's needs, so someone else's need reads as not found.
      const needRes = await db.from('needs').select('*').eq('id', p.needId).maybeSingle();
      if (needRes.error) return pgError(needRes.error);
      const need = needRes.data;
      if (!need) return error(404, 'not_found', 'No such need.');

      const bizRes = await db.from('businesses').select('lat, lon').eq('id', need.business_id).maybeSingle();
      if (bizRes.error) return pgError(bizRes.error);
      const origin = bizRes.data;
      if (!origin || origin.lat == null || origin.lon == null) {
        return error(400, 'needs_location', 'Add your business location (ZIP code) to see matches.');
      }

      const { weights, warm, series } = await loadData();
      assertWeights(weights);

      const listRes = await db.from('listings').select(`${LISTING_COLUMNS}, business:businesses(lat, lon, verification)`)
        .eq('status', 'published').eq('hazard_flag', false).eq('category', need.category).neq('business_id', need.business_id).limit(MAX_LISTINGS); // never match a business with itself
      if (listRes.error) return pgError(listRes.error);
      // A listing's own coordinates win; otherwise its business's. No coordinates at all: it cannot be placed, so it is skipped.
      const listings = (listRes.data ?? []).map((l) => ({
        ...l,
        lat: l.lat ?? l.business?.lat ?? null,
        lon: l.lon ?? l.business?.lon ?? null,
        verification: l.business?.verification ?? 'none',
      }));

      const at = now();
      const needForScore = { ...need, lat: origin.lat, lon: origin.lon };
      const ranked = rankMatches(needForScore, listings, { weights, now: at, limit: p.limit });
      // One query for the trend rows of every material that is shown.
      const ids = [...new Set(ranked.map(({ listing: l }) => seriesFor(series, warmKeyFor(l, warm) ?? l.warm_material ?? l.subtype)?.id).filter(Boolean))];
      let priceIndex = [];
      if (ids.length) {
        const pi = await db.from('price_index').select('series_id, period, value').in('series_id', ids)
          .order('period', { ascending: false }).limit(24 * ids.length);
        if (pi.error) return pgError(pi.error);
        priceIndex = pi.data ?? [];
      }
      const results = ranked.map(({ listing: l, score, reasons, miles }) => {
        const insight = priceInsight(l, { warm, series, priceIndex, comparables: listings, now: at });
        const take = need.qty_max != null ? Math.min(Number(l.quantity), Number(need.qty_max)) : Number(l.quantity);
        return {
          listing_id: l.id,
          title: l.title,
          category: l.category,
          subtype: l.subtype,
          quantity: l.quantity,
          unit: l.unit,
          price: l.price,
          price_unit: l.price_unit,
          distance_mi: miles,
          score,
          reasons,
          price_insight: { label: insight.label, ppi_change_pct: insight.ppiChangePct, ppi_match: insight.ppiMatch }, // ppi_match: 'close' or 'proxy' (a related commodity)
          // The listing's own material, for the quantity this buyer would take. An estimate (EPA WARM v16).
          co2e_avoided_t: co2eAvoided(l, warm, { quantity: take }),
        };
      });
      return json(200, { need_id: need.id, origin: { lat: origin.lat, lon: origin.lon }, results });
    } catch {
      // Missing or invalid data files land here too: a clean 500 with no path or detail.
      return error(500, 'internal_error', 'Something went wrong. Please try again.');
    }
  };
}

let real;
export default async function handler(req, context) {
  if (!real) {
    const { guard } = await import('./_lib/guard.mjs');
    real = makeMatch({ guard });
  }
  return real(req, context);
}
