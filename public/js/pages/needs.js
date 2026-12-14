// Needs (Wren): what I'm looking for. Each need opens its ranked matches.
import { h, clear, button, emptyState, loadingState, listGroup, listRow } from '../ui/components.js';
import { needTitle, needSummary, relativeTime } from '../ui/format.js';
import { failureView, openNeedSheet } from '../ui/marketplace.js';
import { listMyNeeds } from '../data/needs.js';

export default async function render(root) {
  let alive = true;
  const page = h('div', { class: 'mk-page stack' });
  root.append(page);
  async function draw() {
    clear(page);
    page.append(h('h1', { class: 'title-large' }, 'Needs'), loadingState(3, 'Loading your needs…'));
    let rows;
    try { rows = await listMyNeeds(); } catch (err) {
      if (!alive) return;
      clear(page);
      page.append(h('h1', { class: 'title-large' }, 'Needs'), failureView(err, { onRetry: draw, title: 'Your needs didn’t load' }));
      return;
    }
    if (!alive) return;
    clear(page);
    page.append(h('h1', { class: 'title-large' }, 'Needs'));
    const post = () => openNeedSheet({ onSaved: draw });
    if (!rows.length) {
      page.append(emptyState({ title: 'No needs yet', body: 'Tell us what you’re looking for and we’ll rank the best listings near you.', action: button({ label: 'Post a need', onClick: post }), iconName: 'tag' }));
      return;
    }
    page.append(h('p', { class: 'text-secondary' }, 'Open a need to see the listings that match it best.'), button({ label: 'Post a need', variant: 'secondary', onClick: post }));
    page.append(listGroup(rows.map((n) => listRow({ title: needTitle(n), href: `/needs/${n.id}`, subtitle: needSummary(n), trailing: relativeTime(n.created_at) })), { label: 'Your needs' }));
  }
  await draw();
  return () => { alive = false; };
}
