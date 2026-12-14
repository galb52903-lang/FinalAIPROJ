// Fixture data for the e2e mocks. Shapes follow supabase/migrations and docs/architecture-plan.md section 5.
// All values are fake. No real keys, tokens or emails.
export const SUPABASE_ORIGIN = 'https://abcdefghijklmnop.supabase.co';
export const AUTH_STORAGE_KEY = 'sb-abcdefghijklmnop-auth-token'; // supabase-js: sb-<project ref>-auth-token

const ids = {
  bizA: '11111111-1111-4111-8111-111111111111',
  bizB: '22222222-2222-4222-8222-222222222222',
  userSupplier: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  userAdmin: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  userPlain: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  l1: '33333333-3333-4333-8333-333333333331',
  l2: '33333333-3333-4333-8333-333333333332',
  l3: '33333333-3333-4333-8333-333333333333',
  draft: '44444444-4444-4444-8444-444444444444',
  prop: '55555555-5555-4555-8555-555555555555',
  conv: '66666666-6666-4666-8666-666666666666',
  bizNew: '77777777-7777-4777-8777-777777777777',
};
export { ids };

export const users = {
  supplier: { id: ids.userSupplier, email: 'supplier@example.test', display_name: 'Sam Supplier', role: 'user', business_id: ids.bizA },
  admin: { id: ids.userAdmin, email: 'admin@example.test', display_name: 'Ada Admin', role: 'super_admin', business_id: null },
  noBusiness: { id: ids.userPlain, email: 'new@example.test', display_name: 'Nia New', role: 'user', business_id: null },
};

export const businesses = [
  { id: ids.bizA, name: 'Bayfront Fabrication', city: 'Miami Beach', zip: '33139', lat: 25.79065, lon: -80.13005, verification: 'verified', verified_at: '2026-11-01T00:00:00Z', created_at: '2026-10-01T00:00:00Z' },
  { id: ids.bizB, name: 'Little River Plastics', city: 'Miami', zip: '33127', lat: 25.8, lon: -80.19, verification: 'email', verified_at: null, created_at: '2026-10-02T00:00:00Z' },
];

const base = { subtype: null, condition: 'good', weight_lbs: null, price_unit: 'per_unit', warm_material: null, ai_confidence: 0.9, hazard_flag: false, not_hazardous_declared: true, pickup_from: null, expires_at: null, created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z' };
export const listings = [
  { ...base, id: ids.l1, business_id: ids.bizA, status: 'published', category: 'plastics', subtype: 'HDPE', title: 'HDPE regrind, 20 bags', description: 'Clean natural HDPE regrind, stored indoors.', quantity: 20, unit: 'bags', price: 45, lat: 25.79065, lon: -80.13005, business: { name: 'Bayfront Fabrication', city: 'Miami Beach', verification: 'verified' }, photos: [{ id: 'p1', storage_path: `${ids.bizA}/${ids.l1}/a.jpg`, position: 0 }] },
  { ...base, id: ids.l2, business_id: ids.bizB, status: 'published', category: 'metals', subtype: 'steel', title: 'Steel angle offcuts', description: 'Mixed 2 in angle offcuts.', quantity: 3, unit: 'pallets', price: 120, lat: 25.8, lon: -80.19, business: { name: 'Little River Plastics', city: 'Miami', verification: 'email' }, photos: [] },
  { ...base, id: ids.l3, business_id: ids.bizB, status: 'published', category: 'wood', subtype: 'lumber', title: 'Dimensional lumber, 2x4', description: 'Pressure treated 2x4, 8 ft.', quantity: 2, unit: 'short_tons', price: 300, lat: 25.8, lon: -80.19, business: { name: 'Little River Plastics', city: 'Miami', verification: 'email' }, photos: [] },
];

export const priceIndex = [
  { series_id: 'WPU0721', period: '2026-09', value: 250.1, fetched_at: '2026-12-10T00:00:00Z' },
  { series_id: 'WPU0721', period: '2025-09', value: 240.0, fetched_at: '2026-12-10T00:00:00Z' },
];

export const geocodeCache = [{ query: '33139', lat: 25.7907, lon: -80.13, label: 'Miami Beach, Florida', created_at: '2026-12-01T00:00:00Z' }];

// ---- /api/identify-material variants (contract: plan section 5) ----
const draft = { title: 'HDPE regrind (estimated)', category: 'plastics', subtype: 'HDPE', description: 'Natural HDPE regrind in woven bags.', condition: 'good', estimated_quantity: 20, quantity_unit: 'bags', estimated_weight_lbs: 1000, hazard_flag: false, warm_material: 'plastics_hdpe', questions: ['Is the material free of contaminants?'], uncertain_fields: [] };
export const identify = {
  success: { status: 200, body: { draft, status: 'draft', lowConfidence: false } },
  lowConfidence: { status: 200, body: { draft: { ...draft, uncertain_fields: ['condition', 'estimated_quantity'] }, status: 'draft', lowConfidence: true } },
  hazard: { status: 200, body: { draft: { ...draft, title: 'Steel drums (estimated)', category: 'other', hazard_flag: true }, status: 'pending_review', lowConfidence: false } },
  rateLimited: { status: 429, headers: { 'retry-after': String(6 * 3600) }, body: { error: 'rate_limited', message: 'Daily limit reached.', resets_at: '2026-12-15T00:00:00.000Z' } },
  unavailable: { status: 503, body: { error: 'ai_unavailable', message: 'Photo identification is unavailable right now.' } },
  forbidden: { status: 403, body: { error: 'forbidden', message: 'That photo is not in your listing folder.' } },
  notFound: { status: 404, body: { error: 'not_found', message: 'A photo could not be found.' } },
};

// ---- Agents ----
export const agents = [
  { name: 'qa-engineer', display_name: 'Tess', model_alias: 'sonnet', model_id: 'claude-sonnet-5-5', description: 'Tests and release gate', personality: 'Thorough and friendly.', knowledge_files: ['README.md', 'docs/playwright.md'] },
  { name: 'security-engineer', display_name: 'Vera', model_alias: 'opus', model_id: 'claude-opus-4-8', description: 'Threat model and reviews', personality: 'Calm and exact.', knowledge_files: ['README.md'] },
];

export const DIFF = [
  'diff --git a/public/js/ui/format.js b/public/js/ui/format.js',
  '--- a/public/js/ui/format.js',
  '+++ b/public/js/ui/format.js',
  '@@ -1,2 +1,3 @@',
  ' // format helpers',
  '+// e2e proposal marker',
  ' export const x = 1;',
].join('\n');

export const proposal = (over = {}) => ({
  id: ids.prop, agent: 'qa-engineer', request: 'Add a comment to format.js', status: 'ready', diff: DIFF,
  files: [{ path: 'public/js/ui/format.js', content: '// format helpers\n// e2e proposal marker\nexport const x = 1;\n' }],
  error: null, commit_sha: null, created_by: ids.userAdmin, created_at: '2026-12-14T09:00:00Z', updated_at: '2026-12-14T09:01:00Z', ...over,
});
