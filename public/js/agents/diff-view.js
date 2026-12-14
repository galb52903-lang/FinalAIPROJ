// Diff view (Quinn). Renders the server-made unified diff of a proposal. The diff contains model-written
// file content, so it is shown as text only: every line goes in through a text node, never innerHTML.
// Added and removed lines carry a "+"/"-" sign and a visually hidden word, so colour is not the only cue.
import { h } from '../ui/components.js';

/** parseDiff(text) -> { summary, files: [{ path, isNew, added, removed, lines: [{ kind, text }] }] }. Pure. */
export function parseDiff(text) {
  const files = [];
  let summary = '';
  let cur = null;
  for (const line of String(text ?? '').split('\n')) {
    if (!cur && line.startsWith('Summary: ')) { summary = line.slice(9); continue; }
    if (line.startsWith('--- ')) { cur = { path: '', isNew: line === '--- /dev/null', added: 0, removed: 0, lines: [] }; files.push(cur); continue; }
    if (cur && line.startsWith('+++ ') && !cur.path) { cur.path = line.slice(4).replace(/^b\//, ''); continue; }
    if (!cur) continue;
    if (line.startsWith('@@')) cur.lines.push({ kind: 'hunk', text: line });
    else if (line.startsWith('+')) { cur.added += 1; cur.lines.push({ kind: 'add', text: line.slice(1) }); }
    else if (line.startsWith('-')) { cur.removed += 1; cur.lines.push({ kind: 'del', text: line.slice(1) }); }
    else if (line.startsWith(' ')) cur.lines.push({ kind: 'ctx', text: line.slice(1) });
  }
  return { summary, files };
}

/** "3 added, 1 removed" for screen readers. */
export const countsText = (f) => `${f.added} added, ${f.removed} removed`;

// Invisible and bidi control characters become a visible marker, e.g. ⟦U+202E⟧ (Trojan Source).
const INVISIBLE_G = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\u2028\u2029\uFEFF]/g;
export const revealInvisible = (text) => String(text).replace(INVISIBLE_G, (c) => `\u27E6U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}\u27E7`);

const SIGN = { add: '+', del: '-', ctx: ' ', hunk: '' };
const SR = { add: 'Added: ', del: 'Removed: ' };

/** renderDiff(text) -> element: a summary, then one collapsible section per file. */
export function renderDiff(text) {
  const { summary, files } = parseDiff(text);
  const root = h('div', { class: 'diff' });
  if (summary) root.append(h('p', { class: 'diff__summary' }, summary));
  if (!files.length) root.append(h('p', { class: 'diff__empty' }, 'No changes to show.'));
  for (const f of files) {
    const rows = h('pre', { class: 'diff__body', tabindex: '0', 'aria-label': `Changes in ${f.path}` });
    for (const l of f.lines) {
      const row = h('span', { class: `diff__line diff__line--${l.kind}` });
      if (SR[l.kind]) row.append(h('span', { class: 'visually-hidden' }, SR[l.kind]));
      row.append(h('span', { class: 'diff__sign', 'aria-hidden': 'true' }, SIGN[l.kind]), revealInvisible(l.text), '\n');
      rows.append(row);
    }
    root.append(h('details', { class: 'diff__file', open: true },
      h('summary', { class: 'diff__file-head' },
        h('span', { class: 'diff__path' }, revealInvisible(f.path)),
        h('span', { class: 'diff__counts' },
          f.isNew ? 'New file ' : null,
          h('span', { 'aria-hidden': 'true' }, `+${f.added} \u2212${f.removed}`),
          h('span', { class: 'visually-hidden' }, countsText(f)))),
      rows));
  }
  return root;
}
