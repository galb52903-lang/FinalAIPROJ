// Worked example: rank three real-coordinate listings for one buyer need and print the result card text.
// Run: node knowledge/matching-pricing-engineer/examples/rank-demo.mjs
import { matchScore, priceLabel, co2eAvoided } from './scoring.mjs';

// Coordinates from Open-Meteo geocoding (see knowledge/api-integration-expert/examples/geocode.output.txt).
const MIAMI = { lat: 25.77427, lon: -80.19366 };
const need = {
  category: 'plastic', subtype: 'HDPE', qty_min: 500, qty_max: 2000, unit: 'lbs', budget: 400,
  max_distance_mi: 40, conditions: ['new', 'like_new', 'used_good', 'used_fair'], wanted_by: '2027-01-15', ...MIAMI,
};
const base = { category: 'plastic', status: 'published', hazard_flag: false, unit: 'lbs', pickup_from: '2027-01-02', expires_at: '2027-02-01' };
const listings = [
  { id: 'A', title: 'HDPE offcuts, clean', subtype: 'HDPE', quantity: 1200, price: 0.25, condition: 'used_good', verification: 'verified', lat: 25.79065, lon: -80.13005, place: 'Miami Beach' },
  { id: 'B', title: 'HDPE drums, rinsed', subtype: 'HDPE', quantity: 800, price: 0.40, condition: 'used_fair', verification: 'email', lat: 26.12231, lon: -80.14338, place: 'Fort Lauderdale' },
  { id: 'C', title: 'LDPE film rolls', subtype: 'LDPE', quantity: 3000, price: 0.10, condition: 'new', verification: 'none', lat: 25.77427, lon: -80.19366, place: 'Miami' },
].map((l) => ({ ...base, ...l }));

const now = new Date('2026-12-14');
const comps = listings.map((l) => l.price);
const ranked = listings
  .map((l) => ({ l, r: matchScore(need, l, now) }))
  .filter((x) => x.r)
  .sort((a, b) => b.r.score - a.r.score || b.r.factors.distance - a.r.factors.distance); // ties: nearer first

for (const { l, r } of ranked) {
  const tons = (Math.min(l.quantity, need.qty_max) / 2000);
  const co2 = co2eAvoided(l.subtype, tons); // the listing's own material, never the buyer's
  console.log(`${r.score}  ${l.title} · ${l.place} · $${l.price.toFixed(2)}/lb · ${priceLabel(l.price, comps)}`);
  console.log(`    ${r.reasons.join(' · ')} · ${co2 == null ? 'CO2e not estimated' : `≈ ${co2.toFixed(2)} t CO2e avoided (estimate)`}`);
}
