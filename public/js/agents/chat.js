// Agent chat panel (Quinn). Model output is untrusted: it is parsed into a small Markdown tree here and
// rendered with createElement + text nodes only. No innerHTML, no inline styles, no clickable links
// (a link shows as "label (url)" text), so nothing the model writes can run or navigate.
import { h, button, field, banner } from '../ui/components.js';
import { streamChat, stopNotice } from './sse.js';

// ---------- Markdown subset -> tree (pure, tested in node) ----------
// Blocks: code (``` fences), heading (#..###), list (- * or 1.), para. Inlines: code, strong, text.
export function parseInline(text) {
  const out = [];
  const re = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|\[([^\]\n]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ type: 'text', text: text.slice(last, m.index) });
    if (m[1]) out.push({ type: 'code', text: m[1].slice(1, -1) });
    else if (m[2]) out.push({ type: 'strong', text: m[2].slice(2, -2) });
    else out.push({ type: 'text', text: `${m[3]} (${m[4]})` });
    last = re.lastIndex;
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) });
  return out;
}

export function parseMarkdown(src) {
  const lines = String(src ?? '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let para = [];
  let list = null;
  const flushPara = () => { if (para.length) blocks.push({ type: 'para', inlines: parseInline(para.join(' ')) }); para = []; };
  const flushList = () => { if (list) blocks.push(list); list = null; };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fence = /^\s*```\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      flushPara(); flushList();
      const code = [];
      i += 1;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i++]);
      blocks.push({ type: 'code', lang: fence[1] || '', text: code.join('\n') });
      continue;
    }
    const head = /^(#{1,6})\s+(.*)$/.exec(line);
    if (head) { flushPara(); flushList(); blocks.push({ type: 'heading', level: Math.min(head[1].length, 3), inlines: parseInline(head[2]) }); continue; }
    const item = /^\s*(?:([-*])|(\d+)[.)])\s+(.*)$/.exec(line);
    if (item) {
      flushPara();
      const ordered = Boolean(item[2]);
      if (!list || list.ordered !== ordered) { flushList(); list = { type: 'list', ordered, items: [] }; }
      list.items.push(parseInline(item[3]));
      continue;
    }
    if (!line.trim()) { flushPara(); flushList(); continue; }
    flushList();
    para.push(line.trim());
  }
  flushPara(); flushList();
  return blocks;
}

// ---------- tree -> DOM (text nodes only) ----------
function inlineNodes(inlines) {
  return inlines.map((n) => (n.type === 'code' ? h('code', null, n.text) : n.type === 'strong' ? h('strong', null, n.text) : n.text));
}

export function renderMarkdown(src) {
  const frag = h('div', { class: 'agent-md' });
  for (const b of parseMarkdown(src)) {
    if (b.type === 'code') frag.append(h('pre', { class: 'agent-md__code' }, h('code', null, b.text)));
    else if (b.type === 'heading') frag.append(h('p', { class: `agent-md__h agent-md__h${b.level}` }, h('strong', null, inlineNodes(b.inlines))));
    else if (b.type === 'list') frag.append(h(b.ordered ? 'ol' : 'ul', null, b.items.map((it) => h('li', null, inlineNodes(it)))));
    else frag.append(h('p', null, inlineNodes(b.inlines)));
  }
  return frag;
}

// ---------- chat panel ----------
export const MAX_TURNS = 40; // the function accepts at most 40 messages

/**
 * createChatPanel({ agent, onProposeHint }) -> { el, destroy }.
 * The transcript lives in memory for this visit only (nothing about it is stored in the browser).
 */
export function createChatPanel({ agent, deps = {} }) {
  const chat = deps.streamChat ?? streamChat;
  const messages = [];
  let controller = null;

  const log = h('div', { class: 'agent-chat__log', role: 'log', 'aria-live': 'polite', 'aria-label': `Chat with ${agent.display_name}` });
  const input = field({ label: `Message ${agent.display_name}`, type: 'textarea', attrs: { maxlength: '20000' } });
  const send = button({ label: 'Send', type: 'submit' });
  const stop = button({ label: 'Stop', variant: 'secondary', onClick: () => controller?.abort() });
  stop.hidden = true;
  const turnsNote = h('p', { class: 'agent-chat__note' });
  const form = h('form', { class: 'agent-chat__form', onSubmit: (e) => { e.preventDefault(); submit(); } }, input, h('div', { class: 'agent-chat__actions' }, send, stop), turnsNote);

  const bubble = (role, content) => h('div', { class: `agent-chat__msg agent-chat__msg--${role}` },
    h('span', { class: 'visually-hidden' }, role === 'user' ? 'You said: ' : `${agent.display_name} said: `), content);

  if (!messages.length) log.append(h('p', { class: 'agent-chat__empty' }, `Ask ${agent.display_name} anything about their area. To change files, use Propose a change below.`));

  async function submit() {
    const text = input.value().trim();
    if (!text || controller) return;
    if (messages.length + 1 > MAX_TURNS) { turnsNote.textContent = 'This chat is full. Reload the page to start a new one.'; return; }
    log.querySelector('.agent-chat__empty')?.remove();
    messages.push({ role: 'user', content: text });
    log.append(bubble('user', h('p', null, text)));
    input.input.value = '';
    const body = h('div', { class: 'agent-md' }, h('p', { class: 'agent-chat__typing' }, 'Thinking…'));
    const reply = bubble('assistant', body);
    log.append(reply);
    controller = new AbortController();
    // Screen readers wait for the whole reply instead of announcing every token.
    log.setAttribute('aria-busy', 'true');
    send.setLoading(true); stop.hidden = false;
    let acc = '';
    let pending = false;
    const paint = () => { pending = false; renderMarkdownInto(body, acc); };
    try {
      const { stop_reason } = await chat({
        agent: agent.name, messages, signal: controller.signal,
        onText: (t) => { acc += t; if (!pending) { pending = true; requestAnimationFrame(paint); } },
      });
      paint();
      const note = stopNotice(stop_reason);
      if (note) reply.append(h('p', { class: 'agent-chat__note' }, note));
      messages.push({ role: 'assistant', content: acc || '(no text)' });
    } catch (err) {
      paint();
      const aborted = err?.name === 'AbortError';
      reply.append(banner(aborted ? 'Stopped.' : err?.message || 'Something went wrong. Try again.', { tone: aborted ? 'info' : 'danger' }));
      if (acc) messages.push({ role: 'assistant', content: acc });
      else messages.pop(); // keep user/assistant alternation for the next request
    } finally {
      controller = null;
      log.setAttribute('aria-busy', 'false');
      send.setLoading(false); stop.hidden = true;
      turnsNote.textContent = `${messages.length} of ${MAX_TURNS} messages in this chat.`;
      input.input.focus();
    }
  }

  return { el: h('section', { class: 'agent-chat', 'aria-label': 'Chat' }, log, form), destroy: () => controller?.abort() };
}

// Replace the children of `target` with freshly rendered Markdown; returns target (stable node).
function renderMarkdownInto(target, src) {
  target.replaceChildren(...[...renderMarkdown(src).childNodes]);
  return target;
}
