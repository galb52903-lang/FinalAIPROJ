import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as F from '../../public/js/ui/format.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('money', () => {
  assert.equal(F.money(4.5, 'per pallet'), '$4.50 per pallet');
  assert.equal(F.money(12, 'pallets'), '$12 per pallet');
  assert.equal(F.money(1200), '$1,200');
  assert.equal(F.money(0), 'Free');
  assert.equal(F.money(null), 'Ask for a price');
  assert.equal(F.money(undefined, 'per lb'), 'Ask for a price');
});

test('qty and units', () => {
  assert.equal(F.qty(120, 'pallets'), '120 pallets');
  assert.equal(F.qty(1, 'pallets'), '1 pallet');
  assert.equal(F.qty(1200.5, 'lbs'), '1,200.5 lbs');
  assert.equal(F.qty(3, 'short_tons'), '3 short tons');
  assert.equal(F.qty(5, 'each'), '5 each');
  assert.equal(F.qty('x', 'lbs'), '');
});

test('miles is straight-line copy', () => {
  assert.equal(F.miles(0.4), 'Less than 1 mile away');
  assert.equal(F.miles(1.2), '1 mile away');
  assert.equal(F.miles(4.4), '4 miles away');
  assert.equal(F.miles(null), '');
});

test('co2e is always an estimate and matches the chip rounding', () => {
  assert.equal(F.co2e(2.44), '≈ 2.4 t CO2e avoided (estimate)');
  assert.equal(F.co2e(0.9), '≈ 0.90 t CO2e avoided (estimate)');
  assert.equal(F.co2e(12.6), '≈ 13 t CO2e avoided (estimate)');
  assert.equal(F.co2e(null), '');
});

test('relativeTime', () => {
  const now = new Date(2026, 11, 14, 12, 0, 0);
  const ago = (ms) => new Date(now.getTime() - ms);
  assert.equal(F.relativeTime(ago(10_000), now), 'Just now');
  assert.equal(F.relativeTime(ago(5 * 60_000), now), '5 min ago');
  assert.equal(F.relativeTime(ago(3 * 3600_000), now), '3 h ago');
  assert.equal(F.relativeTime(ago(30 * 3600_000), now), 'Yesterday');
  assert.equal(F.relativeTime(ago(4 * 86400_000), now), '4 days ago');
  assert.equal(F.relativeTime(new Date(2026, 10, 2, 9), now), 'Nov 2');
  assert.equal(F.relativeTime('nope', now), '');
});

test('parseNumber', () => {
  assert.equal(F.parseNumber(''), null);
  assert.equal(F.parseNumber('1,200'), 1200);
  assert.equal(F.parseNumber('$4.50'), 4.5);
  assert.ok(Number.isNaN(F.parseNumber('12abc')));
});

test('validateListing: messages sit under fields', () => {
  const bad = F.validateListing({ title: 'ab', category: 'x', quantity: '0', unit: '', price: '', location: '' }, { publish: true });
  assert.equal(bad.ok, false);
  assert.equal(bad.errors.title, 'Enter a title of at least 3 characters.');
  assert.equal(bad.errors.quantity, 'Enter a quantity greater than 0.');
  assert.equal(bad.errors.unit, 'Choose a unit.');
  assert.equal(bad.errors.price, 'Enter a price, or choose Free.');
  assert.equal(bad.errors.location, 'Enter a city or ZIP for pickup.');
  assert.ok(bad.errors.declared);
  const ok = F.validateListing({ title: 'HDPE drums offcuts', category: 'plastic', quantity: '1,200', unit: 'lbs', free: true, location: '33139', declared: true }, { publish: true });
  assert.equal(ok.ok, true);
  assert.equal(ok.values.price, 0);
  assert.equal(ok.values.quantity, 1200);
  assert.equal(ok.values.price_unit, 'per lb');
});

test('validateListing: the declaration is only needed to publish', () => {
  const v = { title: 'Pallets', category: 'wood', quantity: '10', unit: 'pallets', price: '5', location: '33139' };
  assert.equal(F.validateListing(v).ok, true);
  assert.equal(F.validateListing(v, { publish: true }).errors.declared, 'Confirm this to publish your listing.');
});

test('validateNeed', () => {
  assert.equal(F.validateNeed({ category: 'wood' }).ok, true);
  const r = F.validateNeed({ category: 'wood', qty_min: '50', qty_max: '10', unit: 'pallets', max_distance_mi: '900', budget: '-1' });
  assert.ok(r.errors.qty_max && r.errors.max_distance_mi && r.errors.budget);
  assert.ok(F.validateNeed({ category: 'wood', qty_min: '5' }).errors.unit);
  const good = F.validateNeed({ category: 'metal', qty_min: '5', qty_max: '', unit: 'lbs', max_distance_mi: '25', budget: '500', wanted_by: '2027-01-05' });
  assert.deepEqual(good.values, { category: 'metal', subtype: null, qty_min: 5, qty_max: null, unit: 'lbs', max_distance_mi: 25, budget: 500, wanted_by: '2027-01-05' });
});

test('needSummary', () => {
  const s = F.needSummary({ qty_min: 50, qty_max: 200, unit: 'pallets', max_distance_mi: 25, budget: 500 });
  assert.equal(s, '50 to 200 pallets, within 25 miles, up to $500');
  assert.equal(F.needSummary({}), 'Any quantity, any distance');
});

test('validateMessage', () => {
  assert.equal(F.validateMessage('   ').ok, false);
  assert.equal(F.validateMessage('Hi there').text, 'Hi there');
  assert.match(F.validateMessage('x'.repeat(2001)).error, /2,000 characters/);
});

test('error mapping: the new-account listing limit and daily limits', () => {
  const limit = Object.assign(new Error('listing_limit_new_account: new accounts can create at most 5 listings a day'), { code: '54000' });
  assert.equal(F.dataErrorMessage(limit, 'publish', { online: true }), F.COPY.listingLimit);
  const conv = Object.assign(new Error('conversation_limit'), { code: '54000' });
  assert.equal(F.dataErrorMessage(conv, 'conversation', { online: true }), F.COPY.conversationLimit);
  assert.equal(F.dataErrorMessage(Object.assign(new Error('x'), { code: '42501' }), 'account', { online: true }), F.COPY.adminAccount);
  assert.equal(F.dataErrorMessage(Object.assign(new Error('add your business first'), { code: '42501' }), 'listing', { online: true }), F.COPY.noBusiness);
  assert.match(F.dataErrorMessage(Object.assign(new Error('x'), { code: '23514' }), 'publish', { online: true }), /safety box/);
  assert.equal(F.dataErrorMessage(Object.assign(new Error('x'), { code: 'P0002' }), 'listing', { online: true }), F.COPY.notFound);
  assert.equal(F.dataErrorMessage(Object.assign(new Error('x'), { code: '55000' }), 'account', { online: true }), F.COPY.filesNotRemoved);
  assert.equal(F.dataErrorMessage(Object.assign(new Error('x'), { code: '28000' }), 'account', { online: true }), F.COPY.sessionEnded);
  assert.equal(F.dataErrorMessage(new TypeError('Failed to fetch'), 'listing', { online: true }), F.COPY.offline);
  assert.equal(F.dataErrorMessage(new Error('boom'), 'listing', { online: false }), F.COPY.offline);
  assert.equal(F.dataErrorMessage(new Error('boom'), 'listing', { online: true }), F.COPY.generic);
});

test('api error mapping for matches', () => {
  assert.equal(F.apiErrorMessage({ status: 400, code: 'needs_location' }, 'match', { online: true }), F.COPY.needsLocation);
  assert.equal(F.apiErrorMessage({ code: 'offline' }, 'match', { online: true }), F.COPY.offline);
  assert.match(F.apiErrorMessage({ status: 404 }, 'match', { online: true }), /need/);
  assert.match(F.apiErrorMessage({ status: 429 }, 'match', { online: true }), /Too many/);
  assert.match(F.apiErrorMessage({ status: 503 }, 'match', { online: true }), /Matching/);
  assert.equal(F.isNeedsLocation({ body: { error: 'needs_location' } }), true);
});

test('identifyOutcome: the daily AI limit and errors', () => {
  assert.equal(F.identifyOutcome({ status: 'rate_limited' }).message, 'You’ve used today’s 10 AI identifications. Fill in the details yourself, or try again tomorrow.');
  assert.match(F.identifyOutcome({ status: 'rate_limited' }, { verified: true }).message, /30 AI/);
  assert.equal(F.identifyOutcome({ status: 'unavailable' }).kind, 'busy');
  assert.equal(F.identifyOutcome({ status: 'error' }).message, 'AI is busy right now. Fill in the details yourself, or try again.');
  const ok = F.identifyOutcome({ status: 'ok', reviewStatus: 'pending_review', draft: {} });
  assert.deepEqual([ok.kind, ok.hazard], ['ok', true]);
  assert.equal(F.identifyOutcome({ status: 'ok', reviewStatus: 'draft', draft: { hazard_flag: false } }).hazard, false);
});

test('AI draft to form values; uncertain fields map to form keys; no price is invented', () => {
  const form = F.draftToForm({ title: 'HDPE', category: 'plastic', subtype: 'HDPE', condition: 'used_good', estimated_quantity: 40, quantity_unit: 'pallets', estimated_weight_lbs: 900, warm_material: 'HDPE', description: 'x' });
  assert.deepEqual([form.quantity, form.unit, form.weight, form.warm_material, 'price' in form], ['40', 'pallets', '900', 'HDPE', false]);
  assert.equal(F.draftToForm({ category: 'weird', condition: 'weird', warm_material: 'none' }).category, 'other');
  assert.deepEqual([...F.uncertainFormFields(['estimated_quantity', 'quantity_unit', 'category', 'bogus'])].sort(), ['category', 'quantity', 'unit']);
});

test('photoAlt, filterByQuantity, rankByDistance, normalizePlace', () => {
  assert.equal(F.photoAlt({ title: 'Pallets', description: 'Sorted GMA pallets. Some repairs.' }, 1, 3), 'Pallets (photo 2 of 3). Sorted GMA pallets.');
  const rows = [{ id: 1, quantity: 5, unit: 'lbs', lat: 0, lon: 3 }, { id: 2, quantity: 50, unit: 'lbs', lat: 0, lon: 1 }, { id: 3, quantity: 50, unit: 'pallets' }];
  assert.deepEqual(F.filterByQuantity(rows, { minQty: 10 }).map((r) => r.id), [2, 3]);
  assert.deepEqual(F.filterByQuantity(rows, { minQty: 10, unit: 'lbs' }).map((r) => r.id), [2]);
  const dist = (a, b) => Math.abs(a.lon - b.lon);
  assert.deepEqual(F.rankByDistance(rows, { lat: 0, lon: 0 }, 2, dist).map((r) => r.id), [2, 3]);
  assert.deepEqual(F.rankByDistance(rows, null, 0, dist).map((r) => r.id), [1, 2, 3]);
  assert.equal(F.normalizePlace('  Miami   Beach '), 'Miami Beach');
  assert.equal(F.normalizePlace('a'), null);
});

test('statusInfo covers every status and calm review copy', () => {
  for (const s of ['published', 'pending_review', 'draft', 'rejected', 'sold', 'expired']) assert.ok(F.statusInfo(s).label);
  assert.match(F.statusInfo('pending_review').hint, /quick safety review/);
});

test('contact links: database text cannot add mailto or tel parameters', () => {
  assert.equal(F.safeMailto('ana@acme.test'), 'mailto:ana@acme.test');
  for (const bad of ['a@b.co?cc=x@y.z', 'a@b.co&body=hi', 'a<b>@c.de', 'a@b.co,d@e.fg', 'a@b.co;d@e.fg', 'a b@c.de', 'no-at-sign', '', null, 'a@b.co#x', 'a%40@b.co']) {
    assert.equal(F.safeMailto(bad), null, String(bad));
  }
  assert.equal(F.safeTel('(305) 555-0100'), 'tel:3055550100');
  assert.equal(F.safeTel('+1 305.555.0100'), 'tel:+13055550100');
  for (const bad of ['305-555-0100;ext=1', '305 555 0100,,1', 'call me', '123', '+1+305 555 0100', '', null]) {
    assert.equal(F.safeTel(bad), null, String(bad));
  }
});

// ---- static checks on the page files ----
const pageFiles = ['browse', 'listing', 'sell', 'my-listings', 'needs', 'need-matches', 'messages', 'conversation', 'account', 'how-it-works', 'resources', 'not-found'].map((n) => join(root, 'public/js/pages', n + '.js'));
const mine = [...pageFiles, join(root, 'public/js/ui/format.js'), join(root, 'public/js/ui/marketplace.js')];

test('no innerHTML, no inline handlers, no secrets in the marketplace files', () => {
  for (const f of mine) {
    const src = readFileSync(f, 'utf8');
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src), f);
    assert.ok(!/service_role|sb_secret|ANTHROPIC_API_KEY|GITHUB_TOKEN|BLS_API_KEY/.test(src), f);
  }
});

test('marketplace.css has no glass in the content layer', () => {
  const css = readFileSync(join(root, 'public/css/pages/marketplace.css'), 'utf8');
  assert.ok(!/backdrop-filter|glass/i.test(css));
});

test('every relative import in the marketplace files exists', () => {
  for (const f of mine) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/(?:from|import\()\s*['"](\.[^'"]+)['"]/g)) {
      assert.ok(existsSync(resolve(dirname(f), m[1])), `${f} imports missing ${m[1]}`);
    }
  }
});

test('routes point at existing marketplace pages', async () => {
  const { routes } = await import('../../public/js/routes.js');
  for (const r of routes) {
    const m = /import\('\.\/(pages\/[^']+)'\)/.exec(String(r.load));
    if (m) assert.ok(existsSync(join(root, 'public/js', m[1])), `${r.path} -> ${m[1]}`);
  }
});

test('Resources lists the GitHub repo and the main sources', async () => {
  const { RESOURCES, REPO_URL } = await import('../../public/js/pages/resources.js');
  const urls = RESOURCES.flatMap(([, , links]) => links.map((l) => l[1]));
  assert.ok(urls.includes('https://github.com/galb52903-lang/FinalAIPROJ'));
  assert.equal(REPO_URL, 'https://github.com/galb52903-lang/FinalAIPROJ');
  for (const host of ['netlify.com', 'supabase.com', 'claude.com', 'open-meteo.com', 'bls.gov', 'epa.gov', 'developer.apple.com', 'w3.org', 'owasp.org', 'playwright.dev']) {
    assert.ok(urls.some((u) => new URL(u).hostname.endsWith(host)), host);
  }
  assert.ok(urls.every((u) => u.startsWith('https://')));
});
