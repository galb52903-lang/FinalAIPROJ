// Demo data (setup mode only: the site was built without Supabase settings). Sample businesses, listings,
// needs, messages and prices so every screen has something to show. Nothing here is real.
export const DEMO_USER_ID = '00000000-0000-4000-8000-00000000d3e0';

const day = 86_400_000;
const ago = (days, hours = 0) => new Date(Date.now() - days * day - hours * 3_600_000).toISOString();
const ahead = (days) => new Date(Date.now() + days * day).toISOString().slice(0, 10);

export const PHOTO_COLORS = {
  wood: ['#a16207', '#fef3c7'], metal: ['#475569', '#e2e8f0'], plastic: ['#0369a1', '#e0f2fe'],
  paper_cardboard: ['#92400e', '#ffedd5'], construction: ['#57534e', '#f5f5f4'], other: ['#0f766e', '#ccfbf1'],
};

/** A simple drawn "photo" (SVG data URL; img-src allows data:). */
export function demoPhoto(label, category = 'other', n = 1) {
  const [fg, bg] = PHOTO_COLORS[category] || PHOTO_COLORS.other;
  const safe = String(label).replace(/[<>&"']/g, '').slice(0, 34);
  const shapes = {
    wood: '<rect x="70" y="150" width="660" height="60" rx="8"/><rect x="90" y="225" width="620" height="60" rx="8" opacity=".85"/><rect x="110" y="300" width="580" height="60" rx="8" opacity=".7"/>',
    metal: '<rect x="80" y="160" width="640" height="40" rx="20"/><rect x="80" y="220" width="640" height="40" rx="20" opacity=".85"/><rect x="80" y="280" width="640" height="40" rx="20" opacity=".7"/><rect x="80" y="340" width="640" height="40" rx="20" opacity=".55"/>',
    plastic: '<circle cx="250" cy="260" r="110"/><circle cx="430" cy="260" r="110" opacity=".75"/><circle cx="560" cy="260" r="90" opacity=".5"/>',
    paper_cardboard: '<rect x="120" y="150" width="260" height="220" rx="6"/><rect x="420" y="190" width="260" height="180" rx="6" opacity=".75"/>',
    construction: '<rect x="100" y="300" width="180" height="80"/><rect x="290" y="300" width="180" height="80" opacity=".8"/><rect x="480" y="300" width="180" height="80" opacity=".6"/><rect x="195" y="210" width="180" height="80" opacity=".9"/><rect x="385" y="210" width="180" height="80" opacity=".7"/>',
    other: '<rect x="150" y="160" width="500" height="220" rx="24"/>',
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="${bg}"/>`
    + `<g fill="${fg}" transform="translate(0 ${n > 1 ? 20 : 0})">${shapes[category] || shapes.other}</g>`
    + `<text x="400" y="500" font-family="system-ui,sans-serif" font-size="34" fill="${fg}" text-anchor="middle">${safe}</text>`
    + `<text x="400" y="560" font-family="system-ui,sans-serif" font-size="22" fill="${fg}" opacity=".7" text-anchor="middle">Demo photo ${n}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export function seed() {
  const businesses = [
    { id: 'b1', name: 'Demo Fabrication Co.', city: 'Miami, FL', zip: '33130', lat: 25.7663, lon: -80.2006, verification: 'verified', verified_at: ago(40), created_at: ago(90) },
    { id: 'b2', name: 'Bayside Builders', city: 'Miami Beach, FL', zip: '33139', lat: 25.7907, lon: -80.1300, verification: 'verified', verified_at: ago(30), created_at: ago(120) },
    { id: 'b3', name: 'Hialeah Metal Works', city: 'Hialeah, FL', zip: '33010', lat: 25.8576, lon: -80.2781, verification: 'email', verified_at: null, created_at: ago(60) },
    { id: 'b4', name: 'Coral Packaging', city: 'Coral Gables, FL', zip: '33134', lat: 25.7215, lon: -80.2684, verification: 'verified', verified_at: ago(20), created_at: ago(75) },
    { id: 'b5', name: 'Doral Plastics Supply', city: 'Doral, FL', zip: '33172', lat: 25.8195, lon: -80.3553, verification: 'email', verified_at: null, created_at: ago(45) },
    { id: 'b6', name: 'Fort Lauderdale Reclaim', city: 'Fort Lauderdale, FL', zip: '33301', lat: 26.1224, lon: -80.1373, verification: 'verified', verified_at: ago(15), created_at: ago(100) },
  ];
  const L = (id, b, o) => ({
    id, business_id: b, status: 'published', subtype: null, condition: 'used_good', weight_lbs: null,
    price_unit: null, ai_confidence: 0.86, hazard_flag: false, not_hazardous_declared: true,
    pickup_from: ahead(1), expires_at: ahead(30), ...o,
  });
  const at = (b) => businesses.find((x) => x.id === b);
  const near = (b, dLat, dLon) => ({ lat: at(b).lat + dLat, lon: at(b).lon + dLon });
  const listings = [
    L('l01', 'b2', { category: 'wood', subtype: 'dimensional lumber', title: 'Offcut 2x4 pine lumber, 6–8 ft', description: 'About 300 pieces of kiln-dried SPF 2x4 left over from a framing job. Clean, no nails, stored indoors.', quantity: 300, unit: 'pieces', weight_lbs: 2400, price: 450, warm_material: 'Dimensional Lumber', ...near('b2', 0.004, -0.003), created_at: ago(1, 3), updated_at: ago(1, 3) }),
    L('l02', 'b3', { category: 'metal', subtype: 'structural steel', title: 'Steel I-beam drops, W8 and W10', description: 'Twelve structural steel beam offcuts, 4–9 ft. Light surface rust. Forklift loading available.', condition: 'used_fair', quantity: 2.5, unit: 'short_tons', weight_lbs: 5000, price: 900, warm_material: 'Structural Steel', ...near('b3', -0.002, 0.004), created_at: ago(2), updated_at: ago(2) }),
    L('l03', 'b4', { category: 'paper_cardboard', subtype: 'corrugated boxes', title: 'Flat-packed corrugated boxes, 18×18×24', description: 'Six pallets of new double-wall boxes from a cancelled order. Still banded.', condition: 'new', quantity: 6, unit: 'pallets', weight_lbs: 1800, price: 300, warm_material: 'Corrugated Containers', ...near('b4', 0.003, 0.002), created_at: ago(0, 5), updated_at: ago(0, 5) }),
    L('l04', 'b5', { category: 'plastic', subtype: 'HDPE drums', title: 'Empty 55-gal HDPE drums (food grade)', description: 'Forty blue drums that held vegetable glycerin. Rinsed, lids included.', quantity: 40, unit: 'pieces', weight_lbs: 900, price: 400, warm_material: 'HDPE', ...near('b5', 0.001, 0.003), created_at: ago(3), updated_at: ago(3) }),
    L('l05', 'b2', { category: 'construction', subtype: 'clay brick', title: 'Reclaimed Chicago-style clay bricks', description: 'About 2,000 bricks salvaged from a renovation, mortar mostly cleaned off. On pallets.', quantity: 4, unit: 'pallets', weight_lbs: 9000, price: 600, warm_material: 'Clay Bricks', ...near('b2', -0.006, 0.002), created_at: ago(4), updated_at: ago(4) }),
    L('l06', 'b6', { category: 'metal', subtype: 'copper wire', title: 'Insulated copper wire scrap, #12 THHN', description: 'Spools and cut lengths from an electrical fit-out. Mixed colours, sorted in bins.', condition: 'scrap', quantity: 350, unit: 'lbs', weight_lbs: 350, price: 875, warm_material: 'Copper Wire', ...near('b6', 0.002, -0.002), created_at: ago(5), updated_at: ago(5) }),
    L('l07', 'b4', { category: 'wood', subtype: 'MDF sheets', title: 'MDF panels 4×8, 3/4 in, slight edge damage', description: 'Sixty sheets with dinged corners. Fine for shelving, jigs and display work.', condition: 'like_new', quantity: 60, unit: 'pieces', weight_lbs: 5400, price: 720, warm_material: 'Medium-density Fiberboard', ...near('b4', -0.003, -0.004), created_at: ago(6), updated_at: ago(6) }),
    L('l08', 'b3', { category: 'metal', subtype: 'aluminum sheet', title: 'Aluminum sheet offcuts, 0.063 in', description: 'Mixed sizes from a sign shop, 5052 alloy. Protective film still on most pieces.', condition: 'like_new', quantity: 800, unit: 'lbs', weight_lbs: 800, price: 640, warm_material: 'Aluminum Ingot', ...near('b3', 0.005, 0.001), created_at: ago(7), updated_at: ago(7) }),
    L('l09', 'b5', { category: 'plastic', subtype: 'PET film', title: 'Clear PET packaging film rolls', description: 'Twelve partial rolls, 24 in wide. Unused overstock.', condition: 'new', quantity: 12, unit: 'pieces', weight_lbs: 420, price: 180, warm_material: 'PET', ...near('b5', -0.004, -0.002), created_at: ago(8), updated_at: ago(8) }),
    L('l10', 'b6', { category: 'construction', subtype: 'drywall', title: 'Unused drywall sheets, 1/2 in, 4×12', description: 'Fifty-five sheets left after a condo build. Dry, stored on pallets under cover.', condition: 'new', quantity: 55, unit: 'pieces', weight_lbs: 3500, price: 330, warm_material: 'Drywall', ...near('b6', -0.003, 0.004), created_at: ago(9), updated_at: ago(9) }),
    L('l11', 'b2', { category: 'wood', subtype: 'hardwood flooring', title: 'Oak flooring boxes, 3/4 in solid', description: 'Twenty-two boxes (about 440 sq ft) of prefinished red oak. Extra from a job.', condition: 'new', quantity: 440, unit: 'sq_ft', weight_lbs: 1100, price: 1300, warm_material: 'Wood Flooring', ...near('b2', 0.007, 0.001), created_at: ago(10), updated_at: ago(10) }),
    // Waiting for review (shown on the Review page).
    L('l12', 'b5', { status: 'pending_review', category: 'other', subtype: 'drums, unknown residue', title: 'Steel drums with residue', description: 'Twenty 55-gal steel drums. Some residue inside, label partly missing.', condition: 'used_fair', quantity: 20, unit: 'pieces', price: 100, warm_material: 'Steel Cans', hazard_flag: true, ai_confidence: 0.55, ...near('b5', 0.002, 0.002), created_at: ago(0, 8), updated_at: ago(0, 8) }),
    L('l13', 'b3', { status: 'pending_review', category: 'construction', subtype: 'insulation', title: 'Old pipe insulation from a 1970s plant', description: 'Removed during a teardown. Bagged.', condition: 'scrap', quantity: 30, unit: 'pieces', price: 0, warm_material: 'none', hazard_flag: true, ai_confidence: 0.5, ...near('b3', 0.001, -0.003), created_at: ago(1), updated_at: ago(1) }),
    // The demo account's own listings.
    L('l14', 'b1', { category: 'metal', subtype: 'stainless sheet', title: 'Stainless steel sheet remnants, 16 ga', description: 'Brushed 304 stainless remnants from kitchen fabrication. Most pieces 2×3 ft or larger.', condition: 'like_new', quantity: 600, unit: 'lbs', weight_lbs: 600, price: 780, warm_material: 'Mixed Metals', ...near('b1', 0.001, 0.001), created_at: ago(2, 4), updated_at: ago(2, 4) }),
    L('l15', 'b1', { status: 'draft', category: 'wood', subtype: 'pallets', title: 'Standard 48×40 wood pallets', description: 'About 80 GMA pallets, mixed grade A and B.', quantity: 80, unit: 'pieces', weight_lbs: 3200, price: 240, warm_material: 'Dimensional Lumber', ...near('b1', -0.001, 0.002), created_at: ago(0, 2), updated_at: ago(0, 2) }),
  ];
  const listing_photos = [];
  for (const l of listings) {
    const count = ['l01', 'l02', 'l05', 'l14'].includes(l.id) ? 3 : 1;
    for (let i = 0; i < count; i += 1) listing_photos.push({ id: `p-${l.id}-${i}`, listing_id: l.id, storage_path: `${l.business_id}/${l.id}/${i + 1}.jpg`, position: i });
  }
  const needs = [
    { id: 'n1', business_id: 'b1', category: 'metal', subtype: 'steel or aluminum offcuts', qty_min: 200, qty_max: 3000, unit: 'lbs', max_distance_mi: 40, budget: 1200, wanted_by: ahead(14), created_at: ago(3) },
    { id: 'n2', business_id: 'b1', category: 'wood', subtype: 'lumber for crates', qty_min: 100, qty_max: 500, unit: 'pieces', max_distance_mi: 25, budget: 600, wanted_by: ahead(10), created_at: ago(5) },
  ];
  const conversations = [
    { id: 'c1', listing_id: 'l02', buyer_business_id: 'b1', supplier_business_id: 'b3', created_at: ago(1, 6) },
    { id: 'c2', listing_id: 'l14', buyer_business_id: 'b2', supplier_business_id: 'b1', created_at: ago(0, 9) },
  ];
  const OTHER = '00000000-0000-4000-8000-0000000000b3';
  const OTHER2 = '00000000-0000-4000-8000-0000000000b2';
  const messages = [
    { id: 1, conversation_id: 'c1', sender_id: DEMO_USER_ID, body: 'Hi! Are the W10 drops still available? We could pick up Thursday morning.', created_at: ago(1, 6) },
    { id: 2, conversation_id: 'c1', sender_id: OTHER, body: 'Yes, all twelve are here. Thursday works. We have a forklift on site.', created_at: ago(1, 5) },
    { id: 3, conversation_id: 'c1', sender_id: DEMO_USER_ID, body: 'Great. Would $850 work if we take all of them?', created_at: ago(1, 4) },
    { id: 4, conversation_id: 'c1', sender_id: OTHER, body: 'Deal at $850. See you Thursday at 9.', created_at: ago(0, 3) },
    { id: 5, conversation_id: 'c2', sender_id: OTHER2, body: 'Interested in the stainless remnants for a bar build. Can you send a few sizes?', created_at: ago(0, 9) },
  ];
  const conversation_reads = [{ conversation_id: 'c1', last_read_at: ago(1) }, { conversation_id: 'c2', last_read_at: ago(2) }];
  const profiles = [{ id: DEMO_USER_ID, display_name: 'Demo Admin', role: 'super_admin', business_id: 'b1' }];
  const business_contacts = businesses.map((b) => ({ business_id: b.id, email: `hello@${b.name.toLowerCase().replace(/[^a-z]+/g, '')}.example`, phone: '+1 305 555 01' + String(10 + businesses.indexOf(b)) }));
  const audit_log = [
    { target: 'l12', action: 'ai_hazard', detail: { reason: 'Drums show residue and a missing label; contents unknown.' }, at: ago(0, 8) },
    { target: 'l13', action: 'ai_hazard', detail: { reason: 'Pipe insulation from the 1970s may contain asbestos.' }, at: ago(1) },
  ];
  const listing_reports = [{ listing_id: 'l13', reason: 'hazardous', note: 'Looks like old asbestos lagging.', created_at: ago(0, 20) }];
  const agent_proposals = [
    { id: 'pr1', agent: 'ux-designer-apple-hig', request: 'Make the empty state on Needs explain what a need is.', status: 'committed', error: null, commit_sha: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678', diff: null, created_at: ago(2), updated_at: ago(2) },
  ];
  // Monthly producer price index values for the series in data/bls-series.json (made-up but plausible).
  const price_index = [];
  const series = { WPU1022: 330, WPU1017: 310, WPU081: 260, WPU066: 255, WPU0912: 240, WPU133: 300, WPU1012: 280, WPU083: 275, WPU13420101: 290, WPU13710102: 285 };
  const now = new Date();
  Object.entries(series).forEach(([id, base], si) => {
    for (let m = 0; m < 26; m += 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - 1 - m, 1);
      const trend = (si % 3 === 0 ? -0.35 : si % 3 === 1 ? 0.4 : 0.05) * (26 - m);
      const value = Math.round((base + trend + Math.sin(m / 2 + si) * 3) * 10) / 10;
      price_index.push({ series_id: id, period: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, value });
    }
  });
  return {
    businesses, listings, listing_photos, needs, conversations, messages, conversation_reads, profiles,
    business_contacts, audit_log, listing_reports, agent_proposals, price_index, geocode_cache: [],
  };
}

export const PLACES = [
  ['33130', 25.7663, -80.2006, 'Miami, FL 33130'], ['miami', 25.7743, -80.1937, 'Miami, FL'],
  ['33139', 25.7907, -80.1300, 'Miami Beach, FL 33139'], ['miami beach', 25.7907, -80.1300, 'Miami Beach, FL'],
  ['hialeah', 25.8576, -80.2781, 'Hialeah, FL'], ['coral gables', 25.7215, -80.2684, 'Coral Gables, FL'],
  ['doral', 25.8195, -80.3553, 'Doral, FL'], ['fort lauderdale', 26.1224, -80.1373, 'Fort Lauderdale, FL'],
  ['orlando', 28.5384, -81.3789, 'Orlando, FL'], ['tampa', 27.9506, -82.4572, 'Tampa, FL'],
  ['new york', 40.7128, -74.006, 'New York, NY'], ['chicago', 41.8781, -87.6298, 'Chicago, IL'],
];
