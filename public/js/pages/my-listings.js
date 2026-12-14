// My listings (Wren): every listing of my business with its status, Edit, Mark as sold and Delete.
import { h, clear, button, banner, badge, emptyState, loadingState, listGroup, listRow, openSheet, showToast } from '../ui/components.js';
import { qty, money, statusInfo, dataErrorMessage } from '../ui/format.js';
import { failureView } from '../ui/marketplace.js';
import { myListings, updateListing, deleteListing, photoUrls } from '../data/listings.js';
import { getClient } from '../supabase.js';

export default async function render(root) {
  let alive = true;
  const page = h('div', { class: 'mk-page stack' });
  root.append(page);

  async function draw() {
    clear(page);
    page.append(h('h1', { class: 'title-large' }, 'My listings'), loadingState(3, 'Loading your listings…'));
    let rows;
    let notes = new Map();
    try {
      rows = await myListings();
      try {
        const lib = await import('../data/listings.js');
        if (typeof lib.myReviewNotes === 'function') {
          const map = await lib.myReviewNotes(); // { listing_id: { decision, note, decided_at } }
          for (const [id, n] of Object.entries(map || {})) if (n?.note) notes.set(id, n.note);
        } else {
          const { data } = await getClient().rpc('my_listing_review_notes');
          for (const n of data || []) if (n.note && !notes.has(n.listing_id)) notes.set(n.listing_id, n.note);
        }
      } catch { notes = new Map(); }
    } catch (err) {
      if (!alive) return;
      clear(page);
      page.append(h('h1', { class: 'title-large' }, 'My listings'), failureView(err, { onRetry: draw, title: 'Your listings didn’t load' }));
      return;
    }
    if (!alive) return;
    clear(page);
    page.append(h('h1', { class: 'title-large' }, 'My listings'));
    if (!rows.length) {
      page.append(emptyState({ title: 'You haven’t listed anything yet', body: 'Take a photo of a material and we’ll draft the listing for you.', action: button({ label: 'List a material', href: '/sell' }) }));
      return;
    }
    page.append(button({ label: 'List a material', href: '/sell', variant: 'secondary' }));
    const paths = rows.map((r) => r.photos?.[0]?.storage_path).filter(Boolean);
    let urls = new Map();
    try { urls = new Map((await photoUrls(paths)).map((u) => [u.path, u.url])); } catch { /* thumbnails are optional */ }
    if (!alive) return;
    const items = rows.map((r) => {
      const s = statusInfo(r.status);
      const thumb = urls.get(r.photos?.[0]?.storage_path);
      const note = notes.get(r.id);
      const actions = h('div', { class: 'row mk-row-actions' },
        button({ label: 'Edit', href: `/sell/${r.id}`, variant: 'secondary', attrs: { 'aria-label': `Edit ${r.title}` } }),
        r.status === 'published' ? button({ label: 'Mark as sold', variant: 'plain', attrs: { 'aria-label': `Mark ${r.title} as sold` }, onClick: () => markSold(r) }) : null,
        button({ label: 'Delete', variant: 'plain', attrs: { 'aria-label': `Delete ${r.title}` }, onClick: () => confirmDelete(r) }));
      return h('div', null,
        listRow({
          leading: thumb ? h('img', { class: 'mk-thumb-sm', src: thumb, alt: '' }) : null,
          title: r.title, href: r.status === 'draft' ? `/sell/${r.id}` : `/listing/${r.id}`,
          subtitle: `${qty(r.quantity, r.unit)} · ${money(r.price, r.price_unit)}`,
          trailing: badge(s.label, s.tone, { iconName: s.icon }),
        }),
        h('div', { class: 'mk-row-note' },
          s.hint ? h('p', { class: 'text-footnote text-secondary' }, s.hint) : null,
          (r.status === 'rejected' || r.status === 'pending_review') && note ? h('p', { class: 'text-footnote' }, h('strong', null, 'Reviewer’s note: '), note) : null,
          actions));
    });
    page.append(listGroup(items, { label: 'Your listings' }));
  }

  async function markSold(r) {
    try { await updateListing(r.id, { status: 'sold' }); showToast('Marked as sold.', { tone: 'success' }); draw(); }
    catch (err) { showToast(dataErrorMessage(err, 'listing'), { tone: 'error' }); }
  }

  function confirmDelete(r) {
    const err = h('div');
    const del = button({ label: 'Delete listing', variant: 'destructive', full: true, onClick: async () => {
      clear(err); del.setLoading(true);
      try { await deleteListing(r.id); sheet.close(); showToast('Listing deleted.', { tone: 'success' }); draw(); }
      catch (e) { err.append(banner(dataErrorMessage(e, 'listing'), { tone: 'danger' })); del.setLoading(false); }
    } });
    const sheet = openSheet({ title: 'Delete listing?', content: h('div', { class: 'stack' },
      h('p', null, `“${r.title}” and its photos will be removed. This can’t be undone.`), err, del,
      button({ label: 'Keep listing', variant: 'secondary', full: true, onClick: () => sheet.close() })) });
  }

  await draw();
  return () => { alive = false; };
}
