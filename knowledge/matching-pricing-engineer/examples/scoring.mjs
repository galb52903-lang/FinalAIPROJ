// Worked example: Circlo match score, distance, price insight and CO2e.
// Pure functions only, so every number can be unit-tested.
// Spec: docs/01-use-case-and-scoring.md

export const WEIGHTS = {
  material: 30, distance: 20, quantity: 15, price: 15, condition: 10, trust: 5, timing: 5,
};

const CONDITION = { new: 1, like_new: 0.85, used_good: 0.7, used_fair: 0.5, scrap: 0.3 };
const EARTH_RADIUS_MI = 3958.8;

export function haversineMiles(lat1, lon1, lat2, lon2) {
  const r = (d) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 +
    Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lon2 - lon1) / 2) ** 2;
  return 2 * EARTH_RADIUS_MI * Math.asin(Math.sqrt(a));
}

// Returns null when a hard filter removes the listing, else { score, reasons, factors }.
export function matchScore(need, listing, now = new Date()) {
  if (listing.category !== need.category) return null;
  if (listing.hazard_flag || listing.status !== 'published') return null;
  if (listing.expires_at && new Date(listing.expires_at) < now) return null;
  if (!need.conditions.includes(listing.condition)) return null;
  const miles = haversineMiles(need.lat, need.lon, listing.lat, listing.lon);
  if (miles > need.max_distance_mi) return null;

  const f = {};
  f.material = listing.subtype === need.subtype ? 1 : 0.5;
  f.distance = 1 - miles / need.max_distance_mi;
  const qty = listing.quantity;
  f.quantity = qty >= need.qty_min && qty <= need.qty_max ? 1 : Math.min(1, qty / need.qty_min);
  const total = (listing.price ?? 0) * Math.min(qty, need.qty_max);
  f.price = total <= need.budget ? 1 : Math.max(0, 1 - (total - need.budget) / need.budget);
  f.condition = CONDITION[listing.condition];
  f.trust = listing.verification === 'verified' ? 1 : listing.verification === 'email' ? 0.5 : 0;
  f.timing = !need.wanted_by || new Date(listing.pickup_from) <= new Date(need.wanted_by) ? 1 : 0.3;

  const score = Math.round(Object.keys(WEIGHTS).reduce((s, k) => s + WEIGHTS[k] * f[k], 0));
  const labels = {
    material: f.material === 1 ? `Same material (${listing.subtype})` : `Similar material (${listing.subtype})`,
    distance: miles < 1 ? "Less than 1 mile away" : Math.round(miles) === 1 ? "1 mile away" : `${Math.round(miles)} miles away`,
    quantity: f.quantity === 1 ? 'Quantity fits your need' : 'Less than you need',
    price: f.price === 1 ? 'Within your budget' : 'Over your budget',
    condition: `Condition: ${listing.condition.replace('_', ' ')}`,
    trust: f.trust === 1 ? 'Verified business' : 'Not yet verified',
    timing: f.timing === 1 ? 'Ready before your date' : 'Ready after your date',
  };
  // Reasons = the factors that contributed the most points.
  const reasons = Object.keys(WEIGHTS)
    .sort((a, b) => WEIGHTS[b] * f[b] - WEIGHTS[a] * f[a])
    .slice(0, 3)
    .map((k) => labels[k]);
  return { score, reasons, factors: f, miles };
}

// BLS PPI is an index: report the 12-month percent change, not a price.
export function ppiChangePct(latest, yearAgo) {
  return ((latest - yearAgo) / yearAgo) * 100;
}

// Compare a listing's unit price with the median of comparable listings.
export function priceLabel(unitPrice, comparableUnitPrices) {
  if (comparableUnitPrices.length < 5) return 'Not enough listings yet to compare';
  const s = [...comparableUnitPrices].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const median = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  if (unitPrice < median * 0.85) return 'Below typical';
  if (unitPrice > median * 1.15) return 'Above typical';
  return 'Typical';
}

// EPA WARM v16 factors, MTCO2E per short ton (full precision from the Summary Data sheet).
export const WARM = {
  'Dimensional Lumber': { source_reduction: -2.11294331944, recycling: -1.65957592838, landfilling: -0.92340796891 },
  'HDPE': { source_reduction: -1.41929809143, recycling: -0.75845019481, landfilling: 0.020254519141 },
  'LDPE': { source_reduction: -1.79550857875, recycling: null, landfilling: 0.020254519141 }, // WARM has no LDPE recycling factor
};

export function co2eAvoided(material, shortTons, pathway = 'source_reduction') {
  const f = WARM[material];
  if (!f || f[pathway] == null) return null; // shown as "not estimated"
  return (f.landfilling - f[pathway]) * shortTons;
}
