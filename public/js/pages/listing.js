// Listing detail (Wren). Public. Photos by signed URL, price insight, CO2e avoided, verified badge,
// Message supplier, Report. Own listings show their review status instead of Message.
import { h, clear, button, banner, loadingState, errorState, emptyState, badge, hazardBadge, verifiedBadge, categoryBadge, listGroup, listRow, showToast, icon } from '../ui/components.js';
import { qty, money, miles, relativeTime, shortDate, categoryLabel, conditionLabel, statusInfo, safeMailto, safeTel, photoAlt, dataErrorMessage, isOfflineError, COPY } from '../ui/format.js';
import { requireSignIn, insightBlock, co2eBlock, loadPlace, failureView } from '../ui/marketplace.js';
import { getListing, photoUrls, searchListings } from '../data/listings.js';
import { getContacts } from '../data/business.js';
import { startConversation } from '../data/messages.js';
import { haversineMiles, loadInsightData, priceInsight, co2eAvoided } from '../lib/insight.js';
import { navigate, setTitle } from '../router.js';

export default async function render(root, { params, query = {}, profile: initialProfile } = {}) {
  let alive = true;
  const id = params.id;
  const draw = async () => {
    clear(root);
    root.append(h('div', { class: 'mk-page' }, loadingState(2, 'Loading listing…')));
    let listing;
    try { listing = await getListing(id); } catch (err) {
      if (!alive) return;
      clear(root);
      root.append(h('div', { class: 'mk-page' }, failureView(err, { onRetry: draw, title: 'This listing didn’t load' })));
      return;
    }
    if (!alive) return;
    clear(root);
    if (!listing) {
      root.append(h('div', { class: 'mk-page' }, emptyState({ title: 'This listing isn’t available', body: 'It may have been sold, removed or is waiting for review.', action: button({ label: 'Browse materials', href: '/', variant: 'secondary' }) })));
      return;
    }
    setTitle(listing.title);
    const page = h('div', { class: 'mk-page stack' });
    root.append(page);
    await fill(page, listing);
  };

  async function fill(page, listing) {
    const auth = await import('../auth.js');
    let profile = initialProfile;
    try { profile = profile ?? await auth.getProfile(); } catch { /* signed out */ }
    const mine = Boolean(profile?.business_id && profile.business_id === listing.business_id);
    const status = statusInfo(listing.status);

    page.append(h('p', null, h('a', { href: '/' }, '‹ Back to results')));
    // photos
    const paths = (listing.photos || []).map((p) => p.storage_path);
    const gallery = h('div', { class: 'mk-gallery' });
    page.append(gallery);
    (async () => {
      let urls = [];
      try { urls = paths.length ? await photoUrls(paths) : []; } catch { urls = []; }
      if (!alive) return;
      const ok = urls.filter((u) => u.url);
      if (!ok.length) { gallery.append(h('div', { class: 'mk-nophoto' }, icon('box'), h('span', null, paths.length ? 'Photos couldn’t load. Try again later.' : 'No photos'))); return; }
      const main = h('img', { class: 'mk-gallery__main', src: ok[0].url, alt: photoAlt(listing, 0, ok.length) });
      gallery.append(main);
      if (ok.length > 1) {
        const thumbs = h('ul', { class: 'mk-thumbs', 'aria-label': 'Photos' });
        ok.forEach((u, i) => {
          const b = h('button', { type: 'button', class: 'mk-thumb', 'aria-label': `Show photo ${i + 1} of ${ok.length}`, 'aria-pressed': String(i === 0) },
            h('img', { src: u.url, alt: '' }));
          b.addEventListener('click', () => {
            main.src = u.url; main.alt = photoAlt(listing, i, ok.length);
            thumbs.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', 'false'));
            b.setAttribute('aria-pressed', 'true');
          });
          thumbs.append(h('li', null, b));
        });
        gallery.append(thumbs);
      }
    })();

    page.append(h('h1', null, listing.title));
    page.append(h('div', { class: 'row' },
      categoryBadge(categoryLabel(listing.category)),
      listing.condition ? badge(conditionLabel(listing.condition), 'neutral') : null,
      verifiedBadge(listing.business?.verification),
      listing.status === 'pending_review' ? hazardBadge({ pending: true }) : null));
    if (mine && listing.status !== 'published') {
      page.append(banner(status.hint || status.label, { tone: listing.status === 'rejected' ? 'danger' : 'warning', role: 'status' }));
    }

    const origin = loadPlace();
    const dist = origin && Number.isFinite(listing.lat) && Number.isFinite(listing.lon) ? haversineMiles(origin, { lat: listing.lat, lon: listing.lon }) : null;
    page.append(listGroup([
      listRow({ title: 'Quantity', trailing: qty(listing.quantity, listing.unit) }),
      listRow({ title: 'Price', trailing: money(listing.price, listing.price_unit) }),
      listRow({ title: 'Location', subtitle: dist !== null ? `${miles(dist)} (straight-line)` : null, trailing: listing.business?.city || 'Not stated' }),
      listing.pickup_from ? listRow({ title: 'Ready for pickup', trailing: shortDate(listing.pickup_from) }) : null,
      listRow({ title: 'Listed', trailing: relativeTime(listing.created_at) }),
      listRow({ title: 'Supplier', trailing: listing.business?.name || 'A Circlo business' }),
    ].filter(Boolean), { label: 'Listing details' }));

    if (listing.description) page.append(h('section', { 'aria-labelledby': 'desc-h' }, h('h2', { id: 'desc-h' }, 'About this material'), h('p', { class: 'mk-prewrap' }, listing.description)));

    // price insight + CO2e
    const insightSlot = h('section', { 'aria-labelledby': 'ins-h', class: 'stack' }, h('h2', { id: 'ins-h' }, 'Price and impact'), loadingState(1, 'Checking prices…'));
    page.append(insightSlot);
    (async () => {
      let node;
      try {
        const data = await loadInsightData();
        let comparables = [];
        try { comparables = (await searchListings({ category: listing.category, limit: 100 })).filter((c) => c.id !== listing.id); } catch { comparables = []; }
        const insight = priceInsight(listing, { ...data, comparables });
        const tons = co2eAvoided(listing, data.warm);
        node = [insightBlock(insight, { asOf: data.asOf }), co2eBlock(tons)];
      } catch {
        node = [h('p', { class: 'text-secondary' }, 'Price and CO2e details aren’t available right now.')];
      }
      if (!alive) return;
      clear(insightSlot);
      insightSlot.append(h('h2', { id: 'ins-h' }, 'Price and impact'), ...node);
    })();

    // contacts: signed in only
    const contactSlot = h('section', { 'aria-labelledby': 'contact-h', class: 'stack' }, h('h2', { id: 'contact-h' }, 'Contact'));
    page.append(contactSlot);
    const session = await auth.getSession().catch(() => null);
    if (!session) contactSlot.append(h('p', { class: 'text-secondary' }, 'Contact details are shown after you sign in.'));
    else {
      try {
        const c = await getContacts(listing.business_id);
        if (c && (c.email || c.phone)) {
          contactSlot.append(listGroup([
            c.email ? listRow({ title: 'Email', trailing: safeMailto(c.email) ? h('a', { href: safeMailto(c.email) }, c.email) : c.email }) : null,
            c.phone ? listRow({ title: 'Phone', trailing: safeTel(c.phone) ? h('a', { href: safeTel(c.phone) }, c.phone) : c.phone }) : null,
          ].filter(Boolean)));
        } else contactSlot.append(h('p', { class: 'text-secondary' }, 'This business hasn’t added contact details. Send a message instead.'));
      } catch (err) { contactSlot.append(h('p', { class: 'text-secondary' }, isOfflineError(err) ? COPY.offline : 'Contact details didn’t load.')); }
    }

    // actions
    const msgErr = h('div', { role: 'status' });
    const actions = h('div', { class: 'mk-actions stack' });
    if (mine) {
      actions.append(button({ label: 'Edit listing', href: `/sell/${listing.id}`, full: true }));
      actions.append(button({ label: 'My listings', href: '/my-listings', variant: 'secondary', full: true }));
    } else {
      const startMessage = async () => {
        clear(msgErr);
        msg.setLoading(true);
        try {
          const ctx = await requireSignIn('Sign in to contact this business', `/listing/${listing.id}?message=1`);
          if (!ctx) return;
          if (!ctx.profile?.business_id) { navigate(`/business?next=${encodeURIComponent(`/listing/${listing.id}?message=1`)}`); return; }
          if (ctx.profile.business_id === listing.business_id) { showToast('This is your own listing.'); return; }
          const convId = await startConversation(listing.id);
          navigate(`/messages/${convId}`, { replace: query.message === '1' });
        } catch (err) { msgErr.append(banner(dataErrorMessage(err, 'conversation'), { tone: 'danger' })); } finally { msg.setLoading(false); }
      };
      const msg = button({ label: 'Message supplier', full: true, onClick: startMessage });
      // Coming back from "Add your business" or sign-in with ?message=1: continue into the conversation.
      if (query.message === '1' && alive && profile?.business_id) setTimeout(() => { if (alive) startMessage(); }, 0);
      actions.append(msg);
      actions.append(button({ label: 'Report this listing', variant: 'plain', onClick: async () => {
        const { openReportSheet } = await import('../lib/report.js');
        await openReportSheet(listing.id);
      } }));
    }
    actions.append(msgErr);
    page.append(actions);
  }

  await draw();
  return () => { alive = false; };
}
