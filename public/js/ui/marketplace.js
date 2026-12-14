// Shared DOM helpers for the marketplace pages (Wren). Safe DOM only, through components.js h().
import { h, badge, card, insightChip, co2eChip, categoryBadge, verifiedBadge, icon, errorState, offlineState } from './components.js';
import { categoryLabel, conditionLabel, qty, money, miles, relativeTime, photoAlt, isOfflineError } from './format.js';

export const EPA_WARM_URL = 'https://www.epa.gov/waste-reduction-model';
export const PLACE_KEY = 'circlo.place';
export const BROWSE_CACHE_KEY = 'circlo.browse.cache';

export const externalLink = (href, label) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label, h('span', { class: 'visually-hidden' }, ' (opens in a new tab)'));

// ---- stored place (3.3.7: do not ask for the same place twice) ----
export function loadPlace(storage = globalThis.localStorage) {
  try {
    const p = JSON.parse(storage.getItem(PLACE_KEY) || 'null');
    return p && Number.isFinite(p.lat) && Number.isFinite(p.lon) ? p : null;
  } catch { return null; }
}
export function savePlace(place, storage = globalThis.localStorage) {
  try { storage.setItem(PLACE_KEY, JSON.stringify(place)); } catch { /* private mode: fine */ }
}

// ---- sign-in on action (decision 0003: browsing is public) ----
/** Resolves { session, profile } when signed in (asking if needed), or null if the user cancels. */
export async function requireSignIn(reason, next) {
  const auth = await import('../auth.js');
  let session = await auth.getSession();
  if (!session) {
    const { openSignInSheet } = await import('../pages/sign-in-sheet.js');
    const ok = await openSignInSheet({ mode: 'login', next: next || location.pathname + location.search, reason });
    if (!ok) return null;
    session = await auth.getSession();
    if (!session) return null;
  }
  return { session, profile: await auth.getProfile() };
}

// ---- insight and CO2e explanation (copy rules from Milo) ----
/**
 * insight: { label, ppiChangePct|ppi_change_pct, ppiMatch|ppi_match }. asOf: 'YYYY-MM' or null.
 * Returns a Node: chip + plain explanation. null label -> "Not enough listings yet to compare".
 */
export function insightBlock(insight, { asOf } = {}) {
  const label = insight?.label ?? null;
  const pct = insight?.ppiChangePct ?? insight?.ppi_change_pct;
  const match = insight?.ppiMatch ?? insight?.ppi_match;
  const box = h('div', { class: 'mk-insight' });
  if (!label) box.append(h('p', { class: 'text-secondary' }, 'Not enough listings yet to compare'));
  else {
    box.append(insightChip({ label }));
    box.append(h('p', { class: 'text-footnote text-secondary' }, 'Compared with similar listings nearby from the last 90 days.'));
  }
  if (Number.isFinite(pct)) {
    const sign = pct >= 0 ? '+' : '';
    box.append(h('p', { class: 'text-footnote text-secondary' },
      `Producer price trend: ${sign}${pct.toFixed(1)}% over 12 months`,
      match === 'proxy' ? ' (related commodity)' : '',
      asOf ? `, prices as of ${asOf}, preliminary` : ''));
  }
  return box;
}

export function co2eBlock(tons) {
  const chip = co2eChip(tons);
  if (!chip) return h('p', { class: 'text-secondary' }, 'CO2e not estimated');
  return h('div', { class: 'mk-insight' }, chip,
    h('p', { class: 'text-footnote text-secondary' }, 'An estimate of the emissions avoided by reusing this material instead of landfilling it, from the ',
      externalLink(EPA_WARM_URL, 'EPA WARM model'), '.'));
}

// ---- cards ----
/** Result card for a listing row (+ optional miles, signed photo url, insight, co2e tons). */
export function listingCard(row, { url, insight, tons, miles: mi } = {}) {
  const media = url ? h('img', { src: url, alt: photoAlt(row), loading: 'lazy' }) : h('div', { class: 'mk-nophoto' }, icon('box'), h('span', null, 'No photo'));
  const meta = [
    `${qty(row.quantity, row.unit)} · ${money(row.price, row.price_unit)}`,
    [row.business?.city, Number.isFinite(mi) ? miles(mi) : null].filter(Boolean).join(' · '),
  ].filter(Boolean);
  const chips = [categoryBadge(categoryLabel(row.category)), verifiedBadge(row.business?.verification), insight?.label ? insightChip({ label: insight.label }) : null, co2eChip(tons)];
  return card({ media, title: row.title, meta, href: `/listing/${row.id}`, chips });
}


export function conditionBadge(c) { return c ? badge(conditionLabel(c), 'neutral') : null; }
export const ago = (d) => relativeTime(d);

/** errorState or offlineState from a caught error. */
export function failureView(err, { onRetry, title = 'This didn’t load', body = 'Check your connection and try again.' } = {}) {
  return isOfflineError(err)
    ? offlineState({ title: 'You’re offline', body: 'Connect to the internet to see this. Pages you opened before may still work.', onRetry })
    : errorState({ title, body, onRetry });
}

// ---- need form (used by Needs and Matches) ----
import { field as fieldEl, select as selectEl, button as buttonEl, banner as bannerEl, openSheet, showToast } from './components.js';
import { CATEGORIES, UNITS, validateNeed, dataErrorMessage } from './format.js';
import { createNeed, updateNeed } from '../data/needs.js';

/** Sheet to post or edit a need. onSaved(row) runs after a successful save. */
export function openNeedSheet({ need = null, onSaved } = {}) {
  const v = need || {};
  const s = (x) => (x === null || x === undefined ? '' : String(x));
  const f = {
    category: selectEl({ id: 'ncat', label: 'Material', value: v.category || 'other', options: CATEGORIES, required: true }),
    subtype: fieldEl({ id: 'nsub', label: 'Type or grade (optional)', value: s(v.subtype), hint: 'For example HDPE or 2x4 offcuts.' }),
    qty_min: fieldEl({ id: 'nmin', label: 'Least you need (optional)', value: s(v.qty_min), attrs: { inputmode: 'decimal' } }),
    qty_max: fieldEl({ id: 'nmax', label: 'Most you can take (optional)', value: s(v.qty_max), attrs: { inputmode: 'decimal' } }),
    unit: selectEl({ id: 'nunit', label: 'Unit', value: s(v.unit), options: [{ value: '', label: 'Choose a unit' }, ...UNITS.map((u) => ({ value: u.value, label: u.label }))] }),
    max_distance_mi: fieldEl({ id: 'ndist', label: 'Farthest distance in miles (optional)', value: s(v.max_distance_mi), hint: 'Straight-line distance from your business.', attrs: { inputmode: 'numeric' } }),
    budget: fieldEl({ id: 'nbud', label: 'Total budget in USD (optional)', value: s(v.budget), attrs: { inputmode: 'decimal' } }),
    wanted_by: fieldEl({ id: 'nwant', label: 'Needed by (optional)', type: 'date', value: s(v.wanted_by).slice(0, 10) }),
  };
  const err = h('div');
  const save = buttonEl({ label: need ? 'Save changes' : 'Post need', type: 'submit', full: true });
  const form = h('form', { class: 'stack', novalidate: true }, f.category, f.subtype, h('div', { class: 'mk-two' }, f.qty_min, f.qty_max), f.unit, f.max_distance_mi, f.budget, f.wanted_by, err, save);
  const sheet = openSheet({ title: need ? 'Edit need' : 'Post a need', content: form });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clear(err);
    const raw = Object.fromEntries(Object.entries(f).map(([k, c]) => [k, c.value()]));
    const r = validateNeed(raw);
    for (const k of Object.keys(f)) f[k].setError?.(r.errors[k] || null);
    const first = Object.keys(f).find((k) => r.errors[k]);
    if (first) { f[first].input.focus(); return; }
    save.setLoading(true);
    try {
      const row = need ? await updateNeed(need.id, r.values) : await createNeed(r.values);
      sheet.close();
      showToast(need ? 'Need updated.' : 'Need posted.', { tone: 'success' });
      onSaved?.(row);
    } catch (e2) { err.append(bannerEl(dataErrorMessage(e2, 'need'), { tone: 'danger' })); save.setLoading(false); }
  });
  return sheet;
}
