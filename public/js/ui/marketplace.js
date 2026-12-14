// Shared DOM helpers for the marketplace pages (Wren). Safe DOM only (components.js h(); no innerHTML).
import { h, badge, insightChip, co2eChip, categoryBadge, verifiedBadge, icon, errorState, offlineState } from './components.js';
import { co2e, categoryLabel, conditionLabel, qty, money, miles, relativeTime, photoAlt, isOfflineError } from './format.js';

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
      asOf ? `, prices as of ${asOf}` : ''));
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
import { card } from './components.js';

export function conditionBadge(c) { return c ? badge(conditionLabel(c), 'neutral') : null; }
export const ago = (d) => relativeTime(d);

/** errorState or offlineState from a caught error. */
export function failureView(err, { onRetry, title = 'This didn’t load', body = 'Check your connection and try again.' } = {}) {
  return isOfflineError(err)
    ? offlineState({ title: 'You’re offline', body: 'Connect to the internet to see this. Pages you opened before may still work.', onRetry })
    : errorState({ title, body, onRetry });
}
