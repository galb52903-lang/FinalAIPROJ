// Agents page browser helpers (Quinn): SSE parsing, chat Markdown tree, diff parsing, proposal states,
// Refresh prices messages. Pure functions only; no DOM. Run: node --test tests/unit/agents-browser.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSseFrames, streamChat, stopNotice } from '../../public/js/agents/sse.js';
import { parseMarkdown, parseInline } from '../../public/js/agents/chat.js';
import { parseDiff, countsText, revealInvisible } from '../../public/js/agents/diff-view.js';
import { makeProposals, statusView, actionsFor, friendlyDbError, POLL_MS } from '../../public/js/agents/proposals.js';
import { refreshMessage, refreshErrorMessage } from '../../public/js/pages/agents.js';
import { unifiedDiff } from '../../netlify/functions/_lib/diff.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('parseSseFrames keeps partial frames for the next chunk', () => {
  const a = parseSseFrames('event: text\ndata: {"text":"He"}\n\nevent: text\ndata: {"te');
  assert.deepEqual(a.frames, [{ event: 'text', data: { text: 'He' } }]);
  const b = parseSseFrames(a.rest + 'xt":"llo"}\n\nevent: done\ndata: {"stop_reason":"end_turn"}\n\n');
  assert.deepEqual(b.frames.map((f) => f.event), ['text', 'done']);
  assert.equal(b.rest, '');
});

function sseResponse(chunks) {
  const enc = new TextEncoder();
  return { body: new ReadableStream({ start(c) { for (const ch of chunks) c.enqueue(enc.encode(ch)); c.close(); } }) };
}

test('streamChat posts raw to /api/agent-chat, assembles text, returns stop_reason', async () => {
  let seen;
  const apiFetch = async (p, o) => { seen = [p, o]; return sseResponse(['event: text\ndata: {"text":"Hi "}\n\nevent: te', 'xt\ndata: {"text":"there"}\n\nevent: done\ndata: {"stop_reason":"max_tokens"}\n\n']); };
  let out = '';
  const r = await streamChat({ agent: 'qa-engineer', messages: [{ role: 'user', content: 'x' }], onText: (t) => { out += t; } }, { apiFetch });
  assert.equal(out, 'Hi there');
  assert.equal(r.stop_reason, 'max_tokens');
  assert.equal(seen[0], '/api/agent-chat');
  assert.equal(seen[1].raw, true);
  assert.match(stopNotice('max_tokens'), /cut off/);
  assert.equal(stopNotice('end_turn'), null);
});

test('streamChat throws on an error frame and on a stream that ends without done', async () => {
  await assert.rejects(streamChat({ agent: 'a', messages: [] }, { apiFetch: async () => sseResponse(['event: error\ndata: {"error":"rate_limited","message":"Busy"}\n\n']) }), { code: 'rate_limited', message: 'Busy' });
  await assert.rejects(streamChat({ agent: 'a', messages: [] }, { apiFetch: async () => sseResponse(['event: text\ndata: {"text":"x"}\n\n']) }), { code: 'interrupted' });
});

test('Markdown tree: code fences, headings, lists, inline code/bold; links and HTML stay text', () => {
  const md = '# Plan\n\nUse `x` and **y**.\n\n- one\n- two\n\n1. a\n\n```js\nconst a = "<b>";\n```\n<img src=x onerror=alert(1)> [click](javascript:alert(1))';
  const tree = parseMarkdown(md);
  assert.deepEqual(tree.map((b) => b.type), ['heading', 'para', 'list', 'list', 'code', 'para']);
  assert.deepEqual(tree[1].inlines, [{ type: 'text', text: 'Use ' }, { type: 'code', text: 'x' }, { type: 'text', text: ' and ' }, { type: 'strong', text: 'y' }, { type: 'text', text: '.' }]);
  assert.equal(tree[2].ordered, false);
  assert.equal(tree[3].ordered, true);
  assert.deepEqual(tree[4], { type: 'code', lang: 'js', text: 'const a = "<b>";' });
  const last = tree[5].inlines.map((n) => n.text).join('');
  assert.equal(last, '<img src=x onerror=alert(1)> click (javascript:alert(1))');
  assert.ok(tree[5].inlines.every((n) => n.type === 'text'));
  assert.deepEqual(parseInline('plain'), [{ type: 'text', text: 'plain' }]);
  assert.deepEqual(parseMarkdown('```\nunclosed'), [{ type: 'code', lang: '', text: 'unclosed' }]);
});

test('parseDiff reads the server diff: summary, files, counts, line kinds', () => {
  const text = 'Summary: Fix docs.\n\n' + unifiedDiff('docs/a.md', 'x\ny\n', 'x\nz\n') + '\n' + unifiedDiff('docs/b.md', null, 'new\n');
  const d = parseDiff(text);
  assert.equal(d.summary, 'Fix docs.');
  assert.deepEqual(d.files.map((f) => [f.path, f.isNew, f.added, f.removed]), [['docs/a.md', false, 1, 1], ['docs/b.md', true, 1, 0]]);
  assert.deepEqual(d.files[0].lines.map((l) => l.kind), ['hunk', 'ctx', 'del', 'add']);
  assert.equal(d.files[0].lines[3].text, 'z');
  assert.equal(countsText(d.files[0]), '1 added, 1 removed');
  assert.equal(revealInvisible('if (a\u202E) {\u200B}\uFEFF'), 'if (a\u27E6U+202E\u27E7) {\u27E6U+200B\u27E7}\u27E6U+FEFF\u27E7');
  assert.equal(revealInvisible('plain'), 'plain');
});

test('proposal states: approved means Not committed and offers Reject, not Approve', () => {
  assert.equal(statusView({ status: 'approved' }).label, 'Not committed');
  assert.deepEqual(actionsFor({ status: 'approved' }), { viewDiff: true, approve: false, reject: true });
  assert.deepEqual(actionsFor({ status: 'ready' }), { viewDiff: true, approve: true, reject: true });
  assert.deepEqual(actionsFor({ status: 'committed' }), { viewDiff: true, approve: false, reject: false });
  assert.deepEqual(actionsFor({ status: 'running' }), { viewDiff: false, approve: false, reject: true });
  assert.deepEqual(actionsFor({ status: 'queued' }), { viewDiff: false, approve: false, reject: true });
  assert.deepEqual(actionsFor({ status: 'rejected' }), { viewDiff: false, approve: false, reject: false });
  assert.match(friendlyDbError({ code: '54000', message: 'daily limit of 10 proposals reached' }), /10 proposals/);
});

test('proposals.create: rpc first, then the background call with a 20-minute token; poll stops when done', async () => {
  const calls = [];
  const db = {
    rpc: async (name, args) => { calls.push(['rpc', name, args]); return { data: 'pid-1', error: null }; },
    from: () => {
      let n = 0;
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { id: 'pid-1', status: ++polls > 2 ? 'ready' : 'running' }, error: null }) };
      return q;
    },
  };
  let polls = 0;
  const apiFetch = async (p, o) => { calls.push(['api', p, o]); return null; };
  const P = makeProposals(Promise.resolve({ db, apiFetch }));
  assert.equal(await P.create({ agent: 'qa-engineer', request: 'Add a test' }), 'pid-1');
  assert.deepEqual(calls[0], ['rpc', 'create_agent_proposal', { p_agent: 'qa-engineer', p_request: 'Add a test' }]);
  assert.deepEqual(calls[1], ['api', '/api/agent-propose', { body: { proposal_id: 'pid-1' }, minTtlSeconds: 1200 }]);
  const sleeps = [];
  const row = await P.poll('pid-1', { sleep: async (ms) => { sleeps.push(ms); } });
  assert.equal(row.status, 'ready');
  assert.deepEqual(sleeps, [POLL_MS, POLL_MS]);
});

test('Refresh prices: success copy, missing series, cooldown and quota 429s mapped by the page', () => {
  const now = new Date('2026-12-14T15:00:00Z');
  assert.equal(refreshMessage({ rows_upserted: 120, series_count: 6, fetched_at: '2026-12-14T10:00:00Z', missing_series: [] }, now),
    'Prices updated. 120 new rows for 6 price series, as of Dec 14. BLS figures are preliminary.');
  assert.match(refreshMessage({ rows_upserted: 100, series_count: 6, missing_series: ['WPU101'] }, now), /No data came back for: WPU101\.$/);
  const cooldown = (retry_after_s) => ({ status: 429, code: 'cooldown', message: 'server text', body: { error: 'cooldown', message: 'server text', retry_after_s } });
  assert.equal(refreshErrorMessage(cooldown(7 * 3600 - 60)), 'Not refreshed: You can refresh prices again in about 7 hours.');
  assert.equal(refreshErrorMessage(cooldown(60)), 'Not refreshed: You can refresh prices again in about 1 hour.');
  assert.equal(refreshErrorMessage(cooldown(undefined)), 'Not refreshed: You can refresh prices again in about 12 hours.');
  // The message text is no longer parsed: a timestamp in a rate_limited message means nothing.
  assert.match(refreshErrorMessage({ status: 429, code: 'rate_limited', message: 'refreshed at 2026-12-14T10:00:00.000Z' }), /BLS limit/);
  assert.equal(refreshErrorMessage({ status: 429, code: 'rate_limited', message: 'The BLS daily request limit is used up. Prices stay as of the last refresh.' }),
    'Not refreshed: Today\u2019s BLS limit is used up. Try again tomorrow.');
  assert.match(refreshErrorMessage({ status: 502, message: 'BLS returned no values' }), /^Not refreshed: The BLS service/);
  assert.doesNotMatch(refreshErrorMessage({ status: 500, message: 'server detail' }), /server detail/);
});

test('Wren review: no aria-pressed, no toLocaleString, aria-busy while streaming, curly apostrophe', () => {
  const page = readFileSync(path.join(ROOT, 'public/js/pages/agents.js'), 'utf8');
  assert.doesNotMatch(page, /aria-pressed|toLocaleString|class: 'page agents'|showToast\('Prices/);
  assert.match(page, /'aria-current': selected \? 'true' : null/);
  assert.match(page, /\\u2019s proposal/);
  const chat = readFileSync(path.join(ROOT, 'public/js/agents/chat.js'), 'utf8');
  assert.match(chat, /setAttribute\('aria-busy', 'true'\)/);
  assert.match(chat, /setAttribute\('aria-busy', 'false'\)/);
});

test('no innerHTML, outerHTML, insertAdjacentHTML or inline style attributes in Agent Console browser code', () => {
  const files = [
    ...readdirSync(path.join(ROOT, 'public/js/agents')).map((f) => `public/js/agents/${f}`),
    'public/js/pages/agents.js',
  ];
  for (const f of files) {
    const src = readFileSync(path.join(ROOT, f), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|setAttribute\(\s*['"]style|style:\s*['"]/, f);
  }
});
