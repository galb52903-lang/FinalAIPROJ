// /review: the super admin's hazard review queue (Ruth). Decision 0004, docs/06.
// Lists pending_review listings oldest first with why each is queued; Publish or Reject through
// rpc review_listing (checks super_admin and writes audit_log). The route guard and the role check below
// are UX only: RLS and the RPC enforce access.
//
// Safety of displayed text: every string from the database (titles, descriptions, AI reasons, report
// notes) goes in through components.js, which uses text nodes only. The AI reason is member-influenced
// (a member can call flag_listing_hazard with any reason, and photos can steer the model), so it is shown
// under "Reported by the AI check (unverified)" and never as a verdict.
import { h, clear, button, field, select, openSheet, showToast, emptyState, errorState, loadingState,
  badge, banner, categoryBadge, verifiedBadge, listGroup, listRow } from '../ui/components.js';
import { isSuperAdmin } from '../auth.js';
import { qty, conditionLabel, categoryLabel } from '../ui/format.js';
import { photoUrls } from '../data/listings.js';
import { loadReviewQueue, loadReportedLive, reviewListing, reviewErrorMessage, validateDecision,
  AI_REASON_LABEL, REJECT_TEMPLATES, NOTE_MAX } from '../data/review.js';

const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : dateFmt.format(d); };
const ONE_DAY = 24 * 60 * 60 * 1000;
// Prefilled, editable Publish note (Wren's recommendation; the user may change it).
export const PUBLISH_NOTE_DEFAULT = 'Checked photos and description.';

export default async function render(root, { profile } = {}) {
  let alive = true;
  clear(root);
  const page = h('div', { class: 'review stack' });
  root.append(page);

  if (!isSuperAdmin(profile)) {
    page.append(emptyState({ title: 'Not available', body: 'Only Circlo reviewers can open the review queue.', iconName: 'shield' }));
    return () => { alive = false; };
  }

  const heading = h('h1', { tabindex: '-1' }, 'Review queue');
  const refresh = button({ label: 'Refresh', variant: 'secondary', onClick: () => load() });
  const body = h('div', { class: 'stack' });
  page.append(
    h('div', { class: 'review__header row' }, heading, refresh),
    h('p', { class: 'text-secondary' }, 'Listings that need a safety check before they go live, oldest first. Target: 1 business day.'),
    body);

  async function load({ focusHeading = false } = {}) {
    body.replaceChildren(loadingState(3, 'Loading the review queue'));
    refresh.setLoading(true);
    try {
      const [queue, live] = await Promise.all([loadReviewQueue(), loadReportedLive().catch(() => [])]);
      if (!alive) return;
      body.replaceChildren(queueSection(queue), reportedLiveSection(live));
      await attachPhotos(queue);
    } catch (err) {
      if (!alive) return;
      const offline = globalThis.navigator && !navigator.onLine;
      body.replaceChildren(errorState({
        title: offline ? 'You need a connection' : 'Couldn’t load the queue',
        body: offline ? 'Connect to the internet and try again.' : reviewErrorMessage(err),
        onRetry: () => load(),
      }));
    } finally {
      refresh.setLoading(false);
      if (focusHeading && alive) heading.focus();
    }
  }

  function queueSection(queue) {
    const countEl = h('span', { class: 'review__count' }, String(queue.length));
    const section = h('section', { class: 'stack', 'aria-labelledby': 'review-waiting' },
      h('h2', { id: 'review-waiting' }, 'Waiting for review ', h('span', { class: 'visually-hidden' }, '('), countEl, h('span', { class: 'visually-hidden' }, ')')));
    if (!queue.length) {
      section.append(emptyState({ title: 'Nothing to review', body: 'New flagged or reported listings will show up here.', iconName: 'check' }));
      return section;
    }
    const list = h('ol', { class: 'review__list' });
    for (const item of queue) list.append(h('li', null, itemCard(item, () => {
      countEl.textContent = String(Number(countEl.textContent) - 1);
    })));
    section.append(list);
    return section;
  }

  function itemCard(item, onDecided) {
    const l = item.listing;
    const titleId = `review-item-${l.id}`;
    const overdue = Date.now() - new Date(item.waitingSince).getTime() > ONE_DAY;
    const gallery = h('div', { class: 'review__photos', dataset: { listingId: l.id } },
      l.photos.length ? h('p', { class: 'text-secondary text-footnote' }, 'Loading photos…') : h('p', { class: 'text-secondary text-footnote' }, 'No photos'));

    const why = h('ul', { class: 'review__why' });
    for (const reason of item.aiReasons) {
      why.append(h('li', { class: 'review__ai' },
        h('span', { class: 'review__label' }, `${AI_REASON_LABEL}: `),
        h('span', { class: 'review__untrusted' }, reason)));
    }
    if (!item.aiReasons.length && item.sources.includes('AI hazard check')) {
      why.append(h('li', null, h('span', { class: 'review__label' }, `${AI_REASON_LABEL}: `), 'no reason given'));
    }
    if (item.keywordReasons.length) {
      why.append(h('li', null, h('span', { class: 'review__label' }, 'Keyword check: '), item.keywordReasons.join('; ')));
    }
    if (item.reports.count) {
      why.append(h('li', null, h('span', { class: 'review__label' }, 'User reports: '),
        item.reports.byReason.map((r) => `${r.label} (${r.count})`).join(', '),
        item.reports.notes.length
          ? h('ul', { class: 'review__notes' }, item.reports.notes.slice(0, 5).map((n) => h('li', { class: 'review__untrusted' }, n)))
          : null));
    }
    if (item.lastReview) {
      why.append(h('li', null, h('span', { class: 'review__label' }, 'Earlier decision: '),
        `${item.lastReview.decision === 'publish' ? 'Published' : 'Rejected'} ${when(item.lastReview.at)}`,
        item.lastReview.note ? ` (“${item.lastReview.note}”)` : '', '. Edited since.'));
    }
    if (!why.children.length) why.append(h('li', null, item.sources.join(', ')));

    const article = h('article', { class: 'review__item', 'aria-labelledby': titleId },
      gallery,
      h('div', { class: 'review__main stack' },
        h('h3', { id: titleId, tabindex: '-1' }, h('a', { href: `/listing/${l.id}` }, l.title)),
        h('div', { class: 'row' },
          categoryBadge(l.subtype ? `${categoryLabel(l.category)} · ${l.subtype}` : categoryLabel(l.category)),
          l.hazard_flag ? badge('Hazard flagged', 'warning', { iconName: 'alert' }) : null,
          overdue ? badge('Over 1 business day', 'danger', { iconName: 'alert' }) : null),
        h('p', { class: 'card__meta' },
          [l.business?.name, l.business?.city].filter(Boolean).join(' · ') || 'Unknown business', ' ',
          verifiedBadge(l.business?.verification)),
        h('p', { class: 'card__meta' }, [qty(l.quantity, l.unit), l.condition ? conditionLabel(l.condition) : null, `waiting since ${when(item.waitingSince)}`].filter(Boolean).join(' · ')),
        l.description ? h('p', { class: 'review__description review__untrusted' }, l.description) : null,
        h('div', null, h('h4', { class: 'review__why-title' }, 'Why it’s here'), why),
        h('div', { class: 'review__actions row' },
          button({ label: 'Publish', variant: 'primary', attrs: { 'aria-label': `Publish ${l.title}` }, onClick: () => decide(item, 'publish', article, onDecided) }),
          button({ label: 'Reject', variant: 'destructive', attrs: { 'aria-label': `Reject ${l.title}` }, onClick: () => decide(item, 'reject', article, onDecided) }))));
    return article;
  }

  function decide(item, decision, article, onDecided) {
    const l = item.listing;
    const isReject = decision === 'reject';
    const status = h('div', { 'aria-live': 'polite' });
    let template = null;
    let note;
    if (isReject) {
      template = select({ label: 'Reason', options: REJECT_TEMPLATES.map((t) => ({ value: t.id, label: t.label })), value: REJECT_TEMPLATES[0].id });
      note = field({ label: 'Message for the supplier', type: 'textarea', required: true, value: REJECT_TEMPLATES[0].text,
        hint: 'Plain and neutral. Say what the problem is; never explain how to get past the safety check.', attrs: { maxlength: NOTE_MAX } });
      template.input.addEventListener('change', () => {
        const t = REJECT_TEMPLATES.find((x) => x.id === template.value());
        // Fill the message but leave focus on the select (WCAG 3.2.2: a change of setting is not a change of context).
        note.setValue(t ? t.text : '');
      });
    } else {
      note = field({ label: 'Note for the log', type: 'textarea', required: true, value: PUBLISH_NOTE_DEFAULT,
        hint: 'Why this is safe to publish, for example “Wood pallets with minor staining, not used oil.”', attrs: { maxlength: NOTE_MAX } });
    }
    const confirm = button({ label: isReject ? 'Reject listing' : 'Publish listing', variant: isReject ? 'destructive' : 'primary', type: 'submit', full: true });
    const form = h('form', { class: 'stack', novalidate: true },
      h('p', null, isReject ? 'The listing will not go live.' : 'The listing goes live now. This is logged with your name.'),
      h('p', { class: 'text-secondary' }, l.title),
      template, note, status, confirm);
    const sheet = openSheet({ title: isReject ? 'Reject listing' : 'Publish listing', content: form });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (confirm.getAttribute('aria-busy') === 'true') return;
      const v = validateDecision(decision, note.value());
      if (!v.ok) { note.setError(v.message); note.input.focus(); return; }
      note.setError(null);
      status.replaceChildren();
      confirm.setLoading(true);
      try {
        await reviewListing(l.id, decision, v.value.note);
        sheet.close();
        showToast(isReject ? 'Listing rejected.' : 'Listing published.', { tone: 'success' });
        moveFocusAfterRemoval(article);
        onDecided();
      } catch (err) {
        confirm.setLoading(false);
        if (err.code === 'P0002') {
          sheet.close();
          showToast(reviewErrorMessage(err), { tone: 'error' });
          load({ focusHeading: true });
          return;
        }
        status.replaceChildren(banner(reviewErrorMessage(err), { tone: 'danger', role: 'alert' }));
      }
    });
  }

  // Remove the decided item and put focus on the next item's heading (or the page heading).
  function moveFocusAfterRemoval(article) {
    const li = article.closest('li');
    const next = li?.nextElementSibling || li?.previousElementSibling;
    li?.remove();
    const target = next?.querySelector('h3[tabindex]');
    if (target) target.focus();
    else {
      const list = body.querySelector('.review__list');
      if (list && !list.children.length) {
        list.replaceWith(emptyState({ title: 'Nothing to review', body: 'New flagged or reported listings will show up here.', iconName: 'check' }));
      }
      heading.focus();
    }
  }

  function reportedLiveSection(live) {
    if (!live.length) return h('div');
    return h('section', { class: 'stack', 'aria-labelledby': 'review-reported-live' },
      h('h2', { id: 'review-reported-live' }, 'Reported, still live'),
      h('p', { class: 'text-secondary' }, 'These listings have one or two reports. Three reports pause a listing and add it to the queue above.'),
      listGroup(live.map((g) => listRow({
        title: g.listing.title,
        subtitle: g.reports.byReason.map((r) => `${r.label} (${r.count})`).join(', '),
        trailing: `${g.reports.count} ${g.reports.count === 1 ? 'report' : 'reports'}`,
        href: `/listing/${g.listing.id}`,
      })), { label: 'Reported listings that are still live' }));
  }

  // Signed URLs: the "admins read all" storage policy lets a super admin sign photos of queued listings.
  async function attachPhotos(queue) {
    const paths = queue.flatMap((i) => i.listing.photos.map((p) => p.storage_path));
    if (!paths.length) return;
    let urls = [];
    try { urls = await photoUrls(paths, 600); } catch { urls = []; }
    if (!alive) return;
    const byPath = new Map(urls.map((u) => [u.path, u.url]));
    for (const item of queue) {
      const gallery = body.querySelector(`.review__photos[data-listing-id="${CSS.escape(item.listing.id)}"]`);
      if (!gallery || !item.listing.photos.length) continue;
      const imgs = item.listing.photos.map((p, i) => {
        const url = byPath.get(p.storage_path);
        return url ? h('img', { src: url, alt: `Photo ${i + 1} of ${item.listing.photos.length}: ${item.listing.title}`, loading: 'lazy', decoding: 'async' }) : null;
      }).filter(Boolean);
      gallery.replaceChildren(...(imgs.length ? imgs : [h('p', { class: 'text-secondary text-footnote' }, 'Photos could not be loaded')]));
    }
  }

  await load();
  return () => { alive = false; };
}
