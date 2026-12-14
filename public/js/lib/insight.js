// Circlo browser copy of the scoring and insight math, plus the data loader (Milo).
// The block between the shared markers is identical to netlify/functions/_lib/scoring.mjs (a test checks it).
// Usage: const data = await loadInsightData(); data.comparables = nearbyListings;
//        priceInsight(listing, data) -> { label, ppiChangePct, comparableCount }; co2eAvoided(listing, data.warm) -> metric tons | null (an estimate).

// ---- shared:start (identical in netlify/functions/_lib/scoring.mjs and public/js/lib/insight.js; tests/unit/scoring-sync.test.mjs checks it) ----
// Pure functions: no I/O, no clock unless `now` is passed, no hard-coded weights (they come from data/match-weights.json).
// Spec: docs/01-use-case-and-scoring.md and knowledge/matching-pricing-engineer/docs/scoring-spec.md.

export const EARTH_RADIUS_MI = 3958.8;
export const DEFAULT_MAX_DISTANCE_MI = 100; // used when a need has no max distance
export const MIN_COMPARABLES = 5;
export const COMPARABLE_RADIUS_MI = 100;
export const COMPARABLE_DAYS = 90;
export const BELOW_RATIO = 0.85;
export const ABOVE_RATIO = 1.15;
export const FACTOR_KEYS = ['material', 'distance', 'quantity', 'price', 'condition', 'trust', 'timing'];
export const CONDITION_FACTOR = { new: 1, like_new: 0.85, used_good: 0.7, used_fair: 0.5, scrap: 0.3 };
export const UNKNOWN_CONDITION_FACTOR = 0.5;
export const TRUST_FACTOR = { verified: 1, email: 0.5, none: 0 };
export const LATE_PICKUP_FACTOR = 0.3;
export const UNIT_MISMATCH_FACTOR = 0.5; // quantity and price cannot be compared when units differ

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const num = (n) => (n === null || n === undefined || n === '' ? null : Number.isFinite(Number(n)) ? Number(n) : null);
const rad = (d) => (d * Math.PI) / 180;
const norm = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '');
const hasPoint = (p) => p && isNum(num(p.lat)) && isNum(num(p.lon));

/** Straight-line distance in miles between two points {lat, lon}. Not driving distance. */
export function haversineMiles(a, b) {
  const a1 = Number(a.lat), o1 = Number(a.lon), a2 = Number(b.lat), o2 = Number(b.lon);
  const h = Math.sin(rad(a2 - a1) / 2) ** 2 + Math.cos(rad(a1)) * Math.cos(rad(a2)) * Math.sin(rad(o2 - o1) / 2) ** 2;
  return 2 * EARTH_RADIUS_MI * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Rough box around a point, for a first database filter. The exact haversine check is done by the caller. */
export function boundingBox({ lat, lon }, miles) {
  const dLat = miles / 69;
  const dLon = miles / (69 * Math.max(Math.cos(rad(lat)), 0.01));
  return { minLat: lat - dLat, maxLat: lat + dLat, minLon: lon - dLon, maxLon: lon + dLon };
}

/** Weights must be the seven known keys, each a number >= 0, adding up to 100. Throws otherwise. */
export function assertWeights(weights) {
  if (!weights || typeof weights !== 'object') throw new Error('weights are required (data/match-weights.json)');
  let sum = 0;
  for (const k of FACTOR_KEYS) {
    if (!isNum(weights[k]) || weights[k] < 0) throw new Error(`weight "${k}" must be a number >= 0`);
    sum += weights[k];
  }
  if (Math.abs(sum - 100) > 1e-9) throw new Error(`weights must add up to 100, got ${sum}`);
  return weights;
}

export function median(values) {
  const s = values.filter(isNum).sort((x, y) => x - y);
  if (!s.length) return null;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// ---------- price insight ----------

/** BLS PPI is an index, not dollars. 12-month change in percent, or null if either value is missing. */
export function ppiChangePct(latest, yearAgo) {
  const l = num(latest), y = num(yearAgo);
  if (l === null || y === null || y === 0) return null;
  return ((l - y) / y) * 100;
}

/** rows: price_index rows {series_id, period 'YYYY-MM', value}. Compares the newest period with the same month a year earlier. */
export function trendFromRows(rows, seriesId) {
  const mine = (rows ?? []).filter((r) => r && r.series_id === seriesId && /^\d{4}-(0[1-9]|1[0-2])$/.test(r.period) && num(r.value) !== null);
  if (!mine.length) return null;
  const latest = mine.reduce((a, b) => (b.period > a.period ? b : a));
  const base = `${Number(latest.period.slice(0, 4)) - 1}${latest.period.slice(4)}`;
  const prior = mine.find((r) => r.period === base);
  if (!prior) return null;
  return { changePct: ppiChangePct(latest.value, prior.value), latestPeriod: latest.period, basePeriod: base };
}

/** data/bls-series.json: { materials: { "<WARM material>": { series_id: string|null, match: 'close'|'proxy'|null } } }. Returns { id, match } or null. */
export function seriesFor(mapping, materialName) {
  const v = norm(materialName);
  if (!v || !mapping || !mapping.materials) return null;
  const key = Object.keys(mapping.materials).find((k) => k.toLowerCase() === v);
  const row = key ? mapping.materials[key] : null;
  return row && typeof row.series_id === 'string' && row.series_id ? { id: row.series_id, match: row.match ?? null } : null;
}

/** 'below' | 'typical' | 'above', or null when there are fewer than 5 comparable prices. */
export function priceLabel(unitPrice, comparablePrices) {
  const p = num(unitPrice);
  const prices = (comparablePrices ?? []).filter(isNum);
  if (p === null || prices.length < MIN_COMPARABLES) return null;
  const m = median(prices);
  if (p < m * BELOW_RATIO) return 'below';
  if (p > m * ABOVE_RATIO) return 'above';
  return 'typical';
}

/** Unit prices of comparable listings: same subtype, same price unit, within 100 miles, created in the last 90 days, not the listing itself. */
export function comparablePrices(listing, candidates, now = new Date()) {
  if (!listing || !norm(listing.subtype) || !hasPoint(listing)) return [];
  const unit = norm(listing.price_unit ?? listing.unit);
  const cutoff = new Date(now).getTime() - COMPARABLE_DAYS * 86400000;
  const out = [];
  for (const c of candidates ?? []) {
    if (!c || c.id === listing.id) continue;
    if (c.status !== undefined && c.status !== 'published') continue;
    if (c.hazard_flag) continue;
    if (norm(c.subtype) !== norm(listing.subtype)) continue;
    if (norm(c.price_unit ?? c.unit) !== unit) continue;
    const price = num(c.price);
    if (price === null || price <= 0 || !hasPoint(c)) continue;
    const created = Date.parse(c.created_at);
    if (!Number.isFinite(created) || created < cutoff) continue;
    if (haversineMiles(listing, c) > COMPARABLE_RADIUS_MI) continue;
    out.push(price);
  }
  return out;
}

/**
 * data = { warm: <WARM factors>, series: <bls-series mapping>, priceIndex: <price_index rows>, comparables: <nearby listing rows>, now? }.
 * The trend is for the listing's own WARM material. ppiMatch says whether the series is 'close' to it or only a 'proxy' (a related commodity).
 * Returns { label: 'below'|'typical'|'above'|null, ppiChangePct: number|null, ppiMatch, comparableCount }.
 */
export function priceInsight(listing, data = {}) {
  const prices = comparablePrices(listing, data.comparables, data.now);
  const name = warmKeyFor(listing, data.warm) ?? listing?.warm_material ?? listing?.subtype;
  const s = seriesFor(data.series, name);
  const trend = s ? trendFromRows(data.priceIndex, s.id) : null;
  return {
    label: priceLabel(listing?.price, prices),
    ppiChangePct: trend ? trend.changePct : null,
    ppiMatch: trend ? s.match : null,
    comparableCount: prices.length,
  };
}

// ---------- CO2e avoided (EPA WARM v16, MTCO2E per short ton) ----------

const LB_UNITS = ['lb', 'lbs', 'pound', 'pounds'];
const SHORT_TON_UNITS = ['ton', 'tons', 'short ton', 'short tons', 'st'];
const METRIC_TON_UNITS = ['tonne', 'tonnes', 'metric ton', 'metric tons', 'mt'];
const KG_UNITS = ['kg', 'kgs', 'kilogram', 'kilograms'];

/** Short tons for a quantity, or null when the unit is not a weight (then the caller may fall back to the listing weight). */
export function toShortTons(quantity, unit) {
  const q = num(quantity);
  if (q === null || q < 0) return null;
  const u = norm(unit);
  if (LB_UNITS.includes(u)) return q / 2000;
  if (SHORT_TON_UNITS.includes(u)) return q;
  if (METRIC_TON_UNITS.includes(u)) return q * 1.10231131;
  if (KG_UNITS.includes(u)) return q * 0.00110231131;
  return null;
}

/** The WARM material name for a listing: its confirmed warm_material, else its own subtype if that is a WARM name. Never the buyer's material. */
export function warmKeyFor(listing, factors) {
  if (!listing || !factors) return null;
  const names = Object.keys(factors);
  for (const raw of [listing.warm_material, listing.subtype]) {
    const v = norm(raw);
    if (!v || v === 'none') continue;
    const hit = names.find((n) => n.toLowerCase() === v);
    if (hit) return hit;
  }
  return null;
}

/**
 * Metric tons CO2e avoided by reuse: (landfilling - source_reduction) x short tons. An estimate.
 * `factors` is the `factors` object of data/warm-v16.json. `quantity` defaults to the listing's quantity.
 * Returns null when there is no WARM factor, the pathway factor is null, or the weight cannot be worked out.
 */
export function co2eAvoided(listing, factorsOrData, { quantity, pathway = 'source_reduction' } = {}) {
  const factors = factorsOrData && factorsOrData.warm ? factorsOrData.warm : factorsOrData; // accepts loadInsightData() output too
  const key = warmKeyFor(listing, factors);
  if (!key) return null;
  const f = factors[key];
  if (!isNum(f.landfilling) || !isNum(f[pathway])) return null;
  const q = quantity === undefined ? num(listing.quantity) : num(quantity);
  if (q === null || q < 0) return null;
  let tons = toShortTons(q, listing.unit);
  if (tons === null) {
    const w = num(listing.weight_lbs), full = num(listing.quantity);
    if (w === null || w < 0 || full === null || full <= 0) return null;
    tons = (w / 2000) * (q / full);
  }
  return (f.landfilling - f[pathway]) * tons;
}

// ---------- match score ----------

function distanceReason(miles) {
  if (miles < 1) return 'Less than 1 mile away';
  const r = Math.round(miles);
  return r === 1 ? '1 mile away' : `${r} miles away`;
}

/**
 * need: { category, subtype, qty_min, qty_max, unit, max_distance_mi, budget, wanted_by, lat, lon }  (lat/lon = the buyer's business).
 * listing: a published listing row plus lat/lon (own, or its business's) and `verification`.
 * Returns null when a hard filter removes the listing, else { score 0-100, reasons[3], factors, points, miles }.
 */
export function matchScore(need, listing, { weights, now = new Date() } = {}) {
  assertWeights(weights);
  if (!need || !listing) return null;
  if (listing.category !== need.category) return null;
  if (listing.hazard_flag || listing.status !== 'published') return null;
  if (listing.expires_at && Date.parse(listing.expires_at) < new Date(now).getTime()) return null;
  if (!hasPoint(need) || !hasPoint(listing)) return null;
  const maxMi = num(need.max_distance_mi) ?? DEFAULT_MAX_DISTANCE_MI;
  const miles = haversineMiles(need, listing);
  if (miles > maxMi) return null;

  const f = {};
  f.material = norm(need.subtype) && norm(listing.subtype) === norm(need.subtype) ? 1 : 0.5;
  f.distance = maxMi > 0 ? 1 - miles / maxMi : 1;

  const qty = num(listing.quantity) ?? 0;
  const qMin = num(need.qty_min), qMax = num(need.qty_max);
  const sameUnit = !norm(need.unit) || !norm(listing.unit) || norm(need.unit) === norm(listing.unit);
  if (!sameUnit) f.quantity = UNIT_MISMATCH_FACTOR;
  else if (qMin === null && qMax === null) f.quantity = 1;
  else if (qMin !== null && qMin > 0 && qty < qMin) f.quantity = Math.min(1, qty / qMin);
  else if (qMax !== null && qty > qMax) f.quantity = 1; // more than asked: the buyer can take part of it
  else f.quantity = 1;

  const budget = num(need.budget);
  const unitPrice = num(listing.price) ?? 0;
  const priceUnitOk = !norm(listing.price_unit) || !norm(listing.unit) || norm(listing.price_unit) === norm(listing.unit);
  if (budget === null) f.price = 1;
  else if (!sameUnit || !priceUnitOk) f.price = UNIT_MISMATCH_FACTOR;
  else {
    const take = qMax !== null ? Math.min(qty, qMax) : qty;
    const total = unitPrice * take;
    f.price = total <= budget ? 1 : budget > 0 ? Math.max(0, 1 - (total - budget) / budget) : 0;
  }

  f.condition = CONDITION_FACTOR[listing.condition] ?? UNKNOWN_CONDITION_FACTOR;
  f.trust = TRUST_FACTOR[listing.verification] ?? 0;
  const pickup = listing.pickup_from ? Date.parse(listing.pickup_from) : null;
  const wanted = need.wanted_by ? Date.parse(need.wanted_by) : null;
  f.timing = wanted === null || pickup === null || pickup <= wanted ? 1 : LATE_PICKUP_FACTOR;

  const points = {};
  let total = 0;
  for (const k of FACTOR_KEYS) { points[k] = weights[k] * f[k]; total += points[k]; }
  const score = Math.round(total);

  const labels = {
    material: f.material === 1 ? `Same material (${listing.subtype})` : `Similar material (${listing.subtype ?? listing.category})`,
    distance: distanceReason(miles),
    quantity: !sameUnit ? 'Quantity in a different unit' : f.quantity === 1 ? 'Quantity fits your need' : 'Less than you need',
    price: !sameUnit || !priceUnitOk ? 'Price in a different unit' : f.price === 1 ? 'Within your budget' : 'Over your budget',
    condition: `Condition: ${String(listing.condition ?? 'not stated').replace('_', ' ')}`,
    trust: f.trust === 1 ? 'Verified business' : 'Not yet verified',
    timing: f.timing === 1 ? 'Ready before your date' : 'Ready after your date',
  };
  const reasons = FACTOR_KEYS.slice()
    .sort((a, b) => points[b] - points[a] || weights[b] - weights[a] || FACTOR_KEYS.indexOf(a) - FACTOR_KEYS.indexOf(b))
    .slice(0, 3)
    .map((k) => labels[k]);
  return { score, reasons, factors: f, points, miles };
}

/** Scores every listing, drops the filtered ones, sorts by score then nearer first then id. Returns [{ listing, score, reasons, factors, points, miles }]. */
export function rankMatches(need, listings, { weights, now = new Date(), limit = 50 } = {}) {
  const out = [];
  for (const listing of listings ?? []) {
    const r = matchScore(need, listing, { weights, now });
    if (r) out.push({ listing, ...r });
  }
  out.sort((a, b) => b.score - a.score || a.miles - b.miles || String(a.listing.id).localeCompare(String(b.listing.id)));
  return out.slice(0, Math.max(0, limit));
}
// ---- shared:end ----

/**
 * Loads /data/warm-v16.json, /data/bls-series.json and the price_index rows (public read, RLS).
 * Returns { warm: <factors>, warmVersion, series, priceIndex, comparables: [] }. Throws if a data file cannot be read.
 * Show "prices as of <date>" from `asOf` (newest period in price_index) when you display the trend.
 */
export async function loadInsightData({ client, fetchImpl = fetch } = {}) {
  const getJson = async (url) => {
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
    return res.json();
  };
  const [warm, series] = await Promise.all([getJson('/data/warm-v16.json'), getJson('/data/bls-series.json')]);
  let priceIndex = [];
  try {
    const c = client ?? (await import('../supabase.js')).getClient();
    const { data, error } = await c.from('price_index').select('series_id, period, value').order('period', { ascending: false }).limit(500);
    if (!error && Array.isArray(data)) priceIndex = data;
  } catch {
    priceIndex = []; // no trend is shown; the rest still works
  }
  const asOf = priceIndex.reduce((m, r) => (r.period > m ? r.period : m), '') || null;
  return { warm: warm.factors, warmVersion: warm.version, series, priceIndex, asOf, comparables: [] };
}
