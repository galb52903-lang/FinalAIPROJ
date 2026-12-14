// Browse and search (Wren). Public (decision 0003). Search by material, quantity and distance.
// States: first visit, loading, results, no results, place not found, offline (cached), offline (nothing cached), error.
import { h, clear, button, field, select, banner, emptyState, loadingState, showToast } from '../ui/components.js';
import { CATEGORIES, UNITS, DISTANCES, parseNumber, normalizePlace, filterByQuantity, rankByDistance, timeOfDay, isOfflineError } from '../ui/format.js';
import { loadPlace, savePlace, listingCard, failureView, BROWSE_CACHE_KEY } from '../ui/marketplace.js';
import { searchListings, photoUrls } from '../data/listings.js';
import { haversineMiles, loadInsightData, priceInsight, co2eAvoided } from '../lib/insight.js';

const readCache = () => { try { return JSON.parse(localStorage.getItem(BROWSE_CACHE_KEY) || 'null'); } catch { return null; } };
const writeCache = (rows) => {
  try {
    const slim = rows.map((r) => ({ ...r, description: (r.description || '').slice(0, 200), photos: [] }));
    localStorage.setItem(BROWSE_CACHE_KEY, JSON.stringify({ at: new Date().toISOString(), rows: slim }));
  } catch { /* storage full or private: skip */ }
};

export default async function render(root, { query = {}, profile } = {}) {
  clear(root);
  let origin = loadPlace(); // { lat, lon, label }
  let alive = true;
  let token = 0;
  let insightData = null;

  if (!origin && profile?.business_id) {
    try {
      const { getMyBusiness } = await import('../data/business.js');
      const b = await getMyBusiness();
      if (b && Number.isFinite(b.lat) && Number.isFinite(b.lon)) origin = { lat: b.lat, lon: b.lon, label: b.city || b.zip || 'your business' };
    } catch { /* offline: no origin */ }
  }

  const q = field({ id: 'bq', label: 'What are you looking for?', value: query.q || '', attrs: { type: 'search', autocomplete: 'off', enterkeyhint: 'search' } });
  const cat = select({ id: 'bcat', label: 'Material', value: query.category || '', options: [{ value: '', label: 'All materials' }, ...CATEGORIES] });
  const minQty = field({ id: 'bqty', label: 'Minimum quantity', value: '', hint: 'Leave empty to see any amount.', attrs: { inputmode: 'decimal' } });
  const unit = select({ id: 'bunit', label: 'Unit', options: [{ value: '', label: 'Any unit' }, ...UNITS.map((u) => ({ value: u.value, label: u.label }))] });
  const dist = select({ id: 'bdist', label: 'Distance', value: origin ? '50' : '', options: DISTANCES });
  const place = field({ id: 'bplace', label: 'City or ZIP', value: origin?.label || '', hint: 'Distances are straight-line and approximate: a ZIP code counts as the middle of its city.', attrs: { autocomplete: 'postal-code', enterkeyhint: 'search' } });
  const locate = button({ label: 'Use my location', variant: 'plain', icon: 'info', onClick: useLocation });
  const search = button({ label: 'Search', type: 'submit', full: true });

  const form = h('form', { class: 'mk-filters stack', novalidate: true, role: 'search', 'aria-label': 'Search listings' },
    q, h('div', { class: 'mk-two' }, cat, dist), place, locate,
    h('div', { class: 'mk-two' }, minQty, unit), search);
  const out = h('div', { class: 'stack', 'aria-live': 'off' });
  const heading = h('h1', { class: 'title-large' }, 'Find materials near you');
  root.append(h('div', { class: 'mk-page stack' }, heading,
    h('p', { class: 'text-secondary' }, origin ? 'Change your search any time. We’ll keep your place.' : 'Enter a city or ZIP to see listings nearby.'),
    form, out));

  form.addEventListener('submit', (e) => { e.preventDefault(); run(); });

  async function useLocation() {
    locate.setLoading(true);
    try {
      const { currentPosition } = await import('../lib/geocode.js');
      const pos = await currentPosition();
      if (!pos) { place.setError('We couldn’t get your location. Type a city or ZIP instead.'); return; }
      origin = { lat: pos.lat, lon: pos.lon, label: 'your location' };
      savePlace(origin);
      place.setError(null);
      place.setValue('Your location');
      if (!dist.value()) dist.input.value = '50';
      run();
    } catch { place.setError('We couldn’t get your location. Type a city or ZIP instead.'); } finally { locate.setLoading(false); }
  }

  async function resolveTyped() {
    const text = place.value().trim();
    if (!text || text === origin?.label || text === 'Your location') return true;
    const norm = normalizePlace(text);
    if (!norm) { place.setError('We couldn’t find that city or ZIP.'); place.input.focus(); return false; }
    try {
      const { resolvePlace } = await import('../lib/geocode.js');
      const found = await resolvePlace(norm);
      if (!found) { place.setError('We couldn’t find that city or ZIP.'); place.input.focus(); return false; }
      origin = { lat: found.lat, lon: found.lon, label: found.label || norm };
      savePlace(origin);
      place.setError(null);
      return true;
    } catch (err) {
      place.setError(err?.message === 'sign_in_required'
        ? 'Sign in to search a new city or ZIP, or use your location.'
        : isOfflineError(err) ? 'You’re offline. Use a place you searched before, or connect and try again.' : 'We couldn’t look that up right now. Try again.');
      place.input.focus();
      return false;
    }
  }

  async function run() {
    const mine = ++token;
    place.setError(null);
    search.setLoading(true);
    clear(out);
    out.append(loadingState(3, 'Loading listings…'));
    const ok = await resolveTyped();
    if (mine !== token || !alive) return;
    if (!ok) { clear(out); search.setLoading(false); return; }
    if (!place.value().trim()) origin = null;
    const radius = parseNumber(dist.value()) || 0;
    const qtyMin = parseNumber(minQty.value());
    if (Number.isNaN(qtyMin)) { minQty.setError('Enter a number, or leave it empty.'); clear(out); search.setLoading(false); return; }
    minQty.setError(null);
    try {
      let rows = await searchListings({ category: cat.value() || undefined, q: q.value().trim() || undefined, near: origin || undefined, radiusMi: origin ? radius : undefined, limit: 100 });
      if (mine !== token || !alive) return;
      writeCache(rows);
      rows = filterByQuantity(rows, { minQty: qtyMin, unit: unit.value() });
      rows = rankByDistance(rows, origin, origin ? radius : 0, haversineMiles);
      await show(rows, mine);
    } catch (err) {
      if (mine !== token || !alive) return;
      clear(out);
      const cached = readCache();
      if (isOfflineError(err) && cached?.rows?.length) {
        out.append(banner(`You’re offline. Showing results from ${timeOfDay(cached.at)}.`, { tone: 'warning', role: 'status' }));
        const rows = rankByDistance(filterByQuantity(cached.rows, { minQty: Number.isFinite(qtyMin) ? qtyMin : null, unit: unit.value() }), origin, 0, haversineMiles);
        out.append(grid(rows.map((r) => listingCard(r, { miles: r.miles }))));
      } else {
        out.append(failureView(err, { onRetry: run, title: 'Listings didn’t load', body: 'Check your connection and try again.' }));
      }
    } finally {
      if (mine === token) search.setLoading(false);
    }
  }

  const grid = (cards) => h('div', { class: 'grid-cards' }, cards);

  async function show(rows, mine) {
    clear(out);
    heading.textContent = origin ? `Listings near ${origin.label}` : 'Latest listings';
    if (!rows.length) {
      const actions = h('div', { class: 'row mk-center' });
      const radius = parseNumber(dist.value()) || 0;
      if (origin && radius && radius < 50) actions.append(button({ label: 'Widen to 50 miles', variant: 'secondary', onClick: () => { dist.input.value = '50'; run(); } }));
      actions.append(button({ label: 'Clear filters', variant: 'plain', onClick: () => { q.setValue(''); cat.input.value = ''; minQty.setValue(''); unit.input.value = ''; dist.input.value = ''; run(); } }));
      out.append(emptyState({ title: 'No listings match yet', body: 'Try a larger distance or another material. We’ll keep your search.', action: actions, iconName: 'box' }));
      out.append(h('p', { class: 'text-center' }, button({ label: 'Post a need instead', variant: 'plain', href: '/needs' })));
      return;
    }
    out.append(h('p', { class: 'text-secondary', role: 'status' }, `${rows.length} ${rows.length === 1 ? 'listing' : 'listings'}`));
    // photos in one batch, insight data once
    const firstPaths = rows.map((r) => r.photos?.[0]?.storage_path).filter(Boolean);
    const [urls, data] = await Promise.all([
      firstPaths.length ? photoUrls(firstPaths).catch(() => []) : [],
      insightData ? insightData : loadInsightData().catch(() => null),
    ]);
    if (mine !== token || !alive) return;
    insightData = data;
    const urlByPath = new Map(urls.map((u) => [u.path, u.url]));
    const cards = rows.map((r) => {
      let insight = null;
      let tons = null;
      if (data) {
        try { insight = priceInsight(r, { ...data, comparables: rows.filter((c) => c.id !== r.id) }); } catch { insight = null; }
        try { tons = co2eAvoided(r, data.warm); } catch { tons = null; }
      }
      return listingCard(r, { url: urlByPath.get(r.photos?.[0]?.storage_path), insight, tons, miles: r.miles });
    });
    out.append(grid(cards));
    if (!origin) out.append(banner('Add a city or ZIP to sort by distance.', { tone: 'info' }));
  }

  run();
  return () => { alive = false; token += 1; };
}
