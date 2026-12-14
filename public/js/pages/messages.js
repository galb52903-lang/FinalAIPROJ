// Messages list (Wren). Polling, not Realtime (decision 0005): refreshed every 60 s while the page is visible.
import { h, clear, button, emptyState, loadingState, listGroup, listRow } from '../ui/components.js';
import { relativeTime } from '../ui/format.js';
import { failureView } from '../ui/marketplace.js';
import { listConversations } from '../data/messages.js';

export const otherSide = (c, myBusinessId) => (c.buyer_business_id === myBusinessId ? c.supplier : c.buyer)?.name || 'A Circlo business';

export default async function render(root, { profile } = {}) {
  let alive = true;
  const page = h('div', { class: 'mk-page stack' });
  root.append(page);
  const body = h('div', { class: 'stack' });
  page.append(h('h1', { class: 'title-large' }, 'Messages'), body);

  async function draw(first = false) {
    if (first) { clear(body); body.append(loadingState(3, 'Loading messages…')); }
    let rows;
    try { rows = await listConversations(); } catch (err) {
      if (!alive) return;
      if (first || !body.querySelector('.list')) { clear(body); body.append(failureView(err, { onRetry: () => draw(true), title: 'Messages didn’t load' })); }
      return; // a failed refresh keeps what is on screen
    }
    if (!alive) return;
    clear(body);
    if (!rows.length) {
      body.append(emptyState({ title: 'No messages yet', body: 'When you message a supplier, or a buyer messages you, the conversation shows up here.', action: button({ label: 'Browse materials', href: '/', variant: 'secondary' }), iconName: 'box' }));
      return;
    }
    body.append(listGroup(rows.map((c) => {
      const last = c.last_message;
      return listRow({
        title: otherSide(c, profile?.business_id), href: `/messages/${c.id}`, unread: c.unread > 0,
        subtitle: [c.listing?.title, last ? last.body.slice(0, 80) : 'No messages yet'].filter(Boolean).join(' · '),
        trailing: relativeTime(last?.created_at ?? c.created_at),
      });
    }), { label: 'Conversations' }));
  }

  const timer = setInterval(() => { if (!document.hidden) draw(false); }, 60000);
  const onVisible = () => { if (!document.hidden) draw(false); };
  document.addEventListener('visibilitychange', onVisible);
  await draw(true);
  return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
}
