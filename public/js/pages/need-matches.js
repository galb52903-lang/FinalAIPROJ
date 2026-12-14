// Matches for one need (Wren). POST /api/match ranks listings; every card says why ("Match 82" + reasons).
import { h, clear, button, banner, emptyState, loadingState, openSheet, showToast, card, insightChip, co2eChip, categoryBadge, errorState } from '../ui/components.js';
import { needTitle, needSummary, qty, money, miles, categoryLabel, apiErrorMessage, isNeedsLocation, dataErrorMessage, isOfflineError } from '../ui/format.js';
import { failureView, openNeedSheet, insightBlock } from '../ui/marketplace.js';
import { matchScore } from '../ui/components.js';
import { getNeed, deleteNeed } from '../data/needs.js';
import { apiFetch } from '../api.js';
import { navigate, setTitle } from '../router.js';

export default async function render(root, { params } = {}) {
  let alive = true;
  const page = h('div', { class: 'mk-page stack' });
  root.append(page);

  async function draw() {
    clear(page);
    page.append(loadingState(3, 'Finding matches…'));
    let need;
    try { need = await getNeed(params.id); } catch (err) {
      if (!alive) return;
      clear(page); page.append(failureView(err, { onRetry: draw, title: 'This need didn’t load' })); return;
    }
    if (!alive) return;
    clear(page);
    if (!need) {
      page.append(emptyState({ title: 'We couldn’t find that need', body: 'It may have been deleted.', action: button({ label: 'Back to needs', href: '/needs', variant: 'secondary' }) }));
      return;
    }
    setTitle(needTitle(need));
    page.append(h('p', null, h('a', { href: '/needs' }, '‹ All needs')), h('h1', null, needTitle(need)), h('p', { class: 'text-secondary' }, needSummary(need)),
      h('div', { class: 'row' },
        button({ label: 'Edit need', variant: 'secondary', onClick: () => openNeedSheet({ need, onSaved: draw }) }),
        button({ label: 'Delete need', variant: 'plain', onClick: () => confirmDelete(need) })));
    const list = h('div', { class: 'stack' }, loadingState(3, 'Finding matches…'));
    page.append(h('h2', null, 'Matches'), list);
    try {
      const res = await apiFetch('/api/match', { body: { need_id: need.id, limit: 20 } });
      if (!alive) return;
      clear(list);
      const results = res?.results || [];
      if (!results.length) {
        list.append(emptyState({ title: 'No matches yet', body: 'Try a larger distance or a wider quantity. New listings appear here as they’re published, so check back soon.', action: button({ label: 'Edit need', variant: 'secondary', onClick: () => openNeedSheet({ need, onSaved: draw }) }) }));
        return;
      }
      list.append(h('p', { class: 'text-secondary', role: 'status' }, `${results.length} ${results.length === 1 ? 'match' : 'matches'}, best first. Distances are straight-line.`));
      const grid = h('div', { class: 'grid-cards' });
      for (const r of results) {
        const c = card({
          title: r.title, href: `/listing/${r.listing_id}`,
          meta: [`${qty(r.quantity, r.unit)} · ${money(r.price, r.price_unit)}`, miles(r.distance_mi)],
          chips: [categoryBadge(categoryLabel(r.category)), r.price_insight?.label ? insightChip({ label: r.price_insight.label }) : null, co2eChip(r.co2e_avoided_t)],
        });
        c.querySelector('.card__body').append(h('div', { class: 'mk-matchblock' }, matchScore(r.score, r.reasons || [])));
        if (!Number.isFinite(r.co2e_avoided_t)) c.querySelector('.card__body').append(h('p', { class: 'text-footnote text-secondary' }, 'CO2e not estimated'));
        grid.append(c);
      }
      list.append(grid);
    } catch (err) {
      if (!alive) return;
      clear(list);
      if (isNeedsLocation(err)) {
        list.append(emptyState({ title: 'Add your ZIP code', body: 'We need your business location to measure distance. Add a ZIP code to your business and try again.', action: button({ label: 'Edit my business', href: '/business?next=' + encodeURIComponent(`/needs/${need.id}`) }) }));
      } else if (isOfflineError(err)) {
        list.append(failureView(err, { onRetry: draw }));
      } else {
        list.append(errorState({ title: 'Matches didn’t load', body: apiErrorMessage(err, 'match'), onRetry: draw }));
      }
    }
  }

  function confirmDelete(need) {
    const err = h('div');
    const del = button({ label: 'Delete need', variant: 'destructive', full: true, onClick: async () => {
      clear(err); del.setLoading(true);
      try { await deleteNeed(need.id); sheet.close(); showToast('Need deleted.', { tone: 'success' }); navigate('/needs'); }
      catch (e) { err.append(banner(dataErrorMessage(e, 'need'), { tone: 'danger' })); del.setLoading(false); }
    } });
    const sheet = openSheet({ title: 'Delete this need?', content: h('div', { class: 'stack' }, h('p', null, 'You’ll stop seeing matches for it.'), err, del, button({ label: 'Keep need', variant: 'secondary', full: true, onClick: () => sheet.close() })) });
  }

  await draw();
  return () => { alive = false; };
}
