// One conversation (Wren). Polls every 10 s while visible (decision 0005). Plain text only: links are shown as text.
import { h, clear, button, field, banner, emptyState, loadingState } from '../ui/components.js';
import { relativeTime, validateMessage, dataErrorMessage, MESSAGE_MAX } from '../ui/format.js';
import { failureView } from '../ui/marketplace.js';
import { listConversations, getMessages, sendMessage, markRead } from '../data/messages.js';
import { otherSide } from './messages.js';
import { setTitle } from '../router.js';

const POLL_MS = 10000;

export default async function render(root, { params, profile } = {}) {
  let alive = true;
  let lastId = null;
  let busy = false;
  const id = params.id;
  const page = h('div', { class: 'mk-page stack' });
  root.append(page);
  page.append(loadingState(3, 'Loading conversation…'));

  let conv;
  try { conv = (await listConversations()).find((c) => c.id === id); } catch (err) {
    clear(page); page.append(failureView(err, { onRetry: () => location.reload(), title: 'This conversation didn’t load' })); return;
  }
  if (!alive) return;
  clear(page);
  if (!conv) {
    page.append(emptyState({ title: 'We couldn’t find that conversation', body: 'It may have been removed.', action: button({ label: 'All messages', href: '/messages', variant: 'secondary' }) }));
    return;
  }
  const who = otherSide(conv, profile?.business_id);
  setTitle(who);
  const log = h('ol', { class: 'mk-log', role: 'log', 'aria-live': 'polite', 'aria-label': `Messages with ${who}` });
  const status = h('div');
  const input = field({ id: 'msg', label: `Message ${who}`, type: 'textarea', hint: 'Plain text. Up to 2,000 characters. Agree pickup details here.', attrs: { rows: 3, maxlength: MESSAGE_MAX + 200 } });
  const send = button({ label: 'Send', type: 'submit', full: true });
  const form = h('form', { class: 'stack mk-composer', novalidate: true }, input, send);
  page.append(h('p', null, h('a', { href: '/messages' }, '‹ All messages')), h('h1', null, who),
    conv.listing ? h('p', { class: 'text-secondary' }, 'About ', h('a', { href: `/listing/${conv.listing_id}` }, conv.listing.title)) : null,
    status, log, form);

  const mineId = async () => (await (await import('../auth.js')).getSession())?.user?.id;
  const me = await mineId();
  const add = (m) => {
    lastId = m.id;
    const mine = m.sender_id === me;
    log.append(h('li', { class: `mk-msg ${mine ? 'mk-msg--mine' : 'mk-msg--theirs'}` },
      h('span', { class: 'mk-msg__who' }, mine ? 'You' : who),
      h('p', { class: 'mk-msg__body mk-prewrap' }, m.body),
      h('span', { class: 'mk-msg__time' }, relativeTime(m.created_at))));
  };
  const toBottom = () => log.lastElementChild?.scrollIntoView({ block: 'end' });

  async function load(initial) {
    try {
      const msgs = await getMessages(id, initial ? {} : { afterId: lastId });
      if (!alive) return;
      clear(status);
      if (initial && !msgs.length) log.append(h('li', { class: 'text-secondary' }, 'No messages yet. Say hello and agree a pickup time.'));
      if (msgs.length && initial) clear(log);
      else if (msgs.length) log.querySelector('li:not(.mk-msg)')?.remove();
      msgs.forEach(add);
      if (msgs.length) { toBottom(); markRead(id).catch(() => {}); }
      else if (initial) markRead(id).catch(() => {});
    } catch (err) {
      if (!alive) return;
      clear(status);
      status.append(banner(dataErrorMessage(err, 'message') === 'You’re offline. Reconnect and try again.' ? 'You’re offline. New messages will appear when you reconnect.' : 'New messages didn’t load. We’ll try again shortly.', { tone: 'warning', role: 'status' }));
    }
  }
  await load(true);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const v = validateMessage(input.value());
    input.setError(v.ok ? null : v.error);
    if (!v.ok) { input.input.focus(); return; }
    busy = true; send.setLoading(true);
    try {
      const m = await sendMessage(id, v.text);
      if (!alive) return;
      log.querySelector('li:not(.mk-msg)')?.remove();
      add(m); toBottom(); input.setValue(''); input.setError(null); input.input.focus();
    } catch (err) {
      input.setError(`${dataErrorMessage(err, 'message')} Your message is still here.`);
    } finally { busy = false; send.setLoading(false); }
  });
  input.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); } });

  const timer = setInterval(() => { if (!document.hidden) load(false); }, POLL_MS);
  const onVisible = () => { if (!document.hidden) load(false); };
  document.addEventListener('visibilitychange', onVisible);
  return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
}
