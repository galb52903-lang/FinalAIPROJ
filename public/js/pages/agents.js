// Agents page (Quinn): the Agent Console. Super admin only; the router check is UX, the functions and
// RLS enforce it. Lists every agent (name, model, personality, knowledge), chats with one, proposes
// changes, shows the server-made diff, and Approves (one commit on main) or Rejects. Also hosts the
// approvals counter (decision 0012) and the Refresh prices button (decision 0014 section 8).
// All model output is rendered as text (chat.js, diff-view.js). No innerHTML, no inline styles.
import { h, clear, button, field, badge, banner, openSheet, showToast, errorState, loadingState, emptyState } from '../ui/components.js';
import { createChatPanel } from '../agents/chat.js';
import { renderDiff, parseDiff } from '../agents/diff-view.js';
import { shortDate, timeOfDay } from '../ui/format.js';
import { makeProposals, statusView, actionsFor, OPEN } from '../agents/proposals.js';

const MAX_REQUEST = 8000;

export default async function render(root, ctx = {}, deps = {}) {
  const apiFetch = deps.apiFetch ?? (await import('../api.js')).apiFetch;
  const proposals = deps.proposals ?? makeProposals();
  const pollers = new Set();
  let chat = null;
  let state = { agents: [], used: null, limit: 12, selected: null };

  clear(root);
  const counter = h('p', { class: 'agents__counter', 'aria-live': 'polite' });
  const refreshStatus = h('p', { class: 'agents__refresh-status', role: 'status' });
  const refresh = button({ label: 'Refresh prices', variant: 'secondary', onClick: refreshPrices });
  const listEl = h('div', { class: 'agents__list' }, loadingState(4, 'Loading agents'));
  const detail = h('section', { class: 'agents__detail', 'aria-label': 'Agent' });
  root.append(h('div', { class: 'agents' },
    h('header', { class: 'agents__head' },
      h('h1', null, 'Agents'),
      counter,
      h('div', { class: 'agents__tools' }, refresh, refreshStatus)),
    h('div', { class: 'agents__layout' }, listEl, detail)));

  function paintCounter() {
    counter.textContent = state.used === null ? `Up to ${state.limit} approvals a month.` : `${state.used} of ${state.limit} approvals used this month`;
  }

  async function load() {
    try {
      const res = await apiFetch('/api/agents', { method: 'GET' });
      state = { ...state, agents: res.agents ?? [], used: res.approvals_used ?? null, limit: res.approvals_limit ?? 12 };
      paintCounter();
      paintList();
    } catch (err) {
      clear(listEl).append(errorState({ title: 'Can’t load the agents', body: err.message, onRetry: load }));
    }
  }

  function paintList() {
    clear(listEl);
    if (!state.agents.length) { listEl.append(emptyState({ title: 'No agents', body: 'The agent list is empty. Redeploy to rebuild it.' })); return; }
    const ul = h('ul', { class: 'agents__cards', role: 'list' });
    for (const a of state.agents) {
      const selected = state.selected === a.name;
      ul.append(h('li', { class: `agent-card${selected ? ' agent-card--selected' : ''}`, 'aria-current': selected ? 'true' : null },
        h('h2', { class: 'agent-card__name' }, a.display_name, h('span', { class: 'agent-card__id' }, a.name)),
        h('div', { class: 'agent-card__meta' }, badge(`${a.model_alias} · ${a.model_id}`, 'info'), selected ? badge('Selected', 'accent', { iconName: 'check' }) : null),
        h('p', { class: 'agent-card__desc' }, a.description),
        h('details', { class: 'agent-card__more' },
          h('summary', null, 'Personality and knowledge'),
          h('p', null, a.personality || 'No personality section.'),
          h('p', { class: 'agent-card__kpath' }, `Knowledge folder: ${a.knowledge_path} (${a.knowledge_files.length} files)`),
          h('ul', { class: 'agent-card__files' }, a.knowledge_files.map((f) => h('li', null, h('code', null, f))))),
        button({ label: `Open ${a.display_name}`, variant: 'secondary', onClick: () => select(a.name) })));
    }
    listEl.append(ul);
  }

  function select(name) {
    state.selected = name;
    chat?.destroy();
    const agent = state.agents.find((a) => a.name === name);
    paintList();
    clear(detail);
    chat = createChatPanel({ agent, deps: deps.chat });
    const proposalList = h('div', { class: 'agents__proposals' });
    detail.append(
      h('h2', { class: 'agents__detail-title', tabindex: '-1' }, `${agent.display_name} (${agent.name})`),
      h('h3', null, 'Chat'), chat.el,
      h('h3', null, 'Propose a change'), proposeForm(agent, proposalList),
      h('h3', null, 'Proposals'), proposalList);
    detail.querySelector('.agents__detail-title').focus();
    paintProposals(agent, proposalList);
  }

  function proposeForm(agent, proposalList) {
    const req = field({ label: `What should ${agent.display_name} change?`, type: 'textarea', hint: 'The agent reads the repository and proposes files. Nothing is committed until you approve.', attrs: { maxlength: String(MAX_REQUEST) } });
    const go = button({ label: 'Propose', type: 'submit' });
    const msg = h('div', { class: 'agents__propose-msg', role: 'status' });
    return h('form', {
      class: 'agents__propose',
      onSubmit: async (e) => {
        e.preventDefault();
        const text = req.value().trim();
        if (!text) { req.setError?.('Describe the change first.'); return; }
        if (text.length > MAX_REQUEST) { req.setError?.(`Keep it under ${MAX_REQUEST} characters.`); return; }
        req.setError?.(null);
        go.setLoading(true);
        clear(msg);
        try {
          const id = await proposals.create({ agent: agent.name, request: text });
          req.input.value = '';
          msg.append(banner('Working on it. This can take a few minutes; you can keep chatting.', { tone: 'info' }));
          await paintProposals(agent, proposalList);
          watch(id, agent, proposalList);
        } catch (err) {
          msg.append(banner(err.message || 'Could not start the proposal.', { tone: 'danger' }));
        } finally { go.setLoading(false); }
      },
    }, req, go, msg);
  }

  function watch(id, agent, proposalList) {
    if ([...pollers].some((p) => p.id === id)) return;
    const ctrl = new AbortController();
    const p = { id, ctrl };
    pollers.add(p);
    proposals.poll(id, { signal: ctrl.signal }).then((row) => {
      pollers.delete(p);
      if (ctrl.signal.aborted || !row) return;
      if (row.timedOut) showToast('This proposal is taking longer than expected. Reload later to see the result.', { tone: 'error' });
      else if (row.status === 'ready') showToast('A proposal is ready to review.', { tone: 'success' });
      else if (row.status === 'failed') showToast('The proposal failed. See the reason in the list.', { tone: 'error' });
      if (state.selected === agent.name) paintProposals(agent, proposalList);
    }).catch(() => pollers.delete(p));
  }

  async function paintProposals(agent, el) {
    clear(el).append(loadingState(2, 'Loading proposals'));
    let rows;
    try { rows = await proposals.list({ agent: agent.name }); } catch (err) {
      clear(el).append(errorState({ title: 'Can’t load proposals', body: err.message, onRetry: () => paintProposals(agent, el) }));
      return;
    }
    clear(el);
    if (!rows.length) { el.append(h('p', { class: 'agents__none' }, 'No proposals yet.')); return; }
    const ul = h('ul', { class: 'proposals', role: 'list' });
    for (const row of rows) {
      if (OPEN.has(row.status)) watch(row.id, agent, el);
      ul.append(proposalRow(row, agent, el));
    }
    el.append(ul);
  }

  function proposalRow(row, agent, listEl2) {
    const sv = statusView(row);
    const act = actionsFor(row);
    const diffBox = h('div', { class: 'proposal__diff' });
    const note = h('div', { class: 'proposal__note', role: 'status' });
    const li = h('li', { class: 'proposal' },
      h('div', { class: 'proposal__head' },
        badge(sv.label, sv.tone),
        h('time', { class: 'proposal__time', datetime: row.created_at }, `${shortDate(row.created_at)}, ${timeOfDay(row.created_at)}`)),
      h('p', { class: 'proposal__request' }, row.request.length > 280 ? `${row.request.slice(0, 279)}…` : row.request),
      row.status === 'failed' && row.error ? h('p', { class: 'proposal__error' }, row.error) : null,
      row.status === 'approved' ? banner('Not committed. The approval was used but the commit did not happen. Reject it and propose again.', { tone: 'warning' }) : null,
      row.status === 'committed' && row.commit_sha ? h('p', { class: 'proposal__sha' }, 'Commit ', h('code', null, row.commit_sha.slice(0, 7)), '. Netlify deploys it from main.') : null,
      note, diffBox);
    const actions = h('div', { class: 'proposal__actions' });
    if (act.viewDiff) {
      const view = button({
        label: 'Show changes', variant: 'secondary',
        onClick: async () => {
          if (diffBox.firstChild) { clear(diffBox); view.lastChild.textContent = 'Show changes'; return; }
          view.setLoading(true);
          try {
            const full = await proposals.get(row.id);
            diffBox.append(renderDiff(full?.diff ?? ''));
            view.lastChild.textContent = 'Hide changes';
          } catch (err) { note.replaceChildren(banner(err.message, { tone: 'danger' })); } finally { view.setLoading(false); }
        },
      });
      actions.append(view);
    }
    if (act.approve) actions.append(button({ label: 'Approve and commit', onClick: () => confirmApprove(row, agent, listEl2, note) }));
    if (act.reject) actions.append(button({ label: 'Reject', variant: 'destructive', onClick: () => confirmReject(row, agent, listEl2, note) }));
    li.append(actions);
    return li;
  }

  async function confirmApprove(row, agent, listEl2, note) {
    // Load the stored diff first, so the sheet can name every file that will be committed.
    let full;
    try { full = await proposals.get(row.id); } catch (err) { note.replaceChildren(banner(err.message, { tone: 'danger' })); return; }
    const paths = parseDiff(full?.diff ?? '').files.map((f) => f.path);
    const left = state.used === null ? null : state.limit - state.used;
    const ok = button({ label: 'Approve and commit', full: true });
    const changes = h('div', { class: 'proposal__diff' });
    const show = button({
      label: 'Show changes', variant: 'plain',
      onClick: () => {
        if (changes.firstChild) { clear(changes); show.lastChild.textContent = 'Show changes'; return; }
        changes.append(renderDiff(full?.diff ?? ''));
        show.lastChild.textContent = 'Hide changes';
      },
    });
    const sheet = openSheet({
      title: 'Commit this change?',
      content: h('div', null,
        h('p', null, `This commits ${agent.display_name}\u2019s proposal to main as one commit, and Netlify deploys it.`),
        h('p', null, `${paths.length} ${paths.length === 1 ? 'file' : 'files'}:`),
        h('ul', { class: 'agents__sheet-files' }, paths.map((p) => h('li', null, h('code', null, p)))),
        show, changes,
        h('p', null, left === null ? 'It uses one of this month\u2019s approvals.' : `It uses 1 of your ${left} remaining approvals this month.`),
        ok),
    });
    ok.addEventListener('click', async () => {
      ok.setLoading(true);
      try {
        const res = await proposals.approve(row.id);
        sheet.close();
        if (Number.isInteger(res?.approvals_used)) { state.used = res.approvals_used; paintCounter(); }
        showToast(`Committed ${String(res?.commit_sha ?? '').slice(0, 7)}. Netlify will deploy it.`, { tone: 'success' });
      } catch (err) {
        sheet.close();
        const title = err.status === 429 ? 'Monthly limit reached' : 'Not committed';
        note.replaceChildren(banner(`${title}. ${err.message}`, { tone: 'danger', role: 'alert' }));
        if (err.status === 429) showToast(err.message, { tone: 'error' });
      }
      await paintProposals(agent, listEl2);
    });
  }

  function confirmReject(row, agent, listEl2, note) {
    const ok = button({ label: 'Reject proposal', variant: 'destructive', full: true });
    const sheet = openSheet({ title: 'Reject this proposal?', content: h('div', null, h('p', null, 'Nothing is committed. You can propose again later.'), ok) });
    ok.addEventListener('click', async () => {
      ok.setLoading(true);
      try { await proposals.reject(row.id); sheet.close(); showToast('Proposal rejected.'); } catch (err) {
        sheet.close(); note.replaceChildren(banner(err.message, { tone: 'danger' }));
      }
      await paintProposals(agent, listEl2);
    });
  }

  async function refreshPrices() {
    refresh.setLoading(true);
    refreshStatus.textContent = 'Refreshing prices…';
    try {
      const r = await apiFetch('/api/refresh-prices', { body: {} });
      refreshStatus.textContent = refreshMessage(r);
    } catch (err) {
      refreshStatus.textContent = refreshErrorMessage(err);
    } finally { refresh.setLoading(false); }
  }

  await load();
  return () => { chat?.destroy(); for (const p of pollers) p.ctrl.abort(); pollers.clear(); };
}

/** Success text for POST /api/refresh-prices {rows_upserted, series_count, fetched_at, missing_series}. */
export function refreshMessage(r = {}, now = new Date()) {
  const rows = r.rows_upserted ?? 0;
  const series = r.series_count ?? 0;
  const when = r.fetched_at ? shortDate(r.fetched_at, now) : shortDate(now, now);
  const base = `Prices updated. ${rows} new ${rows === 1 ? 'row' : 'rows'} for ${series} price series, as of ${when}. BLS figures are preliminary.`;
  const missing = Array.isArray(r.missing_series) ? r.missing_series : [];
  return missing.length ? `${base} No data came back for: ${missing.join(', ')}.` : base;
}

const COOLDOWN_HOURS = 12;

/**
 * Error text, mapped by error code; the server's own text is never shown. Both 429s use the code
 * rate_limited today: the 12-hour cooldown message carries the last refresh time (ISO), the BLS quota
 * one does not, so that is how they are told apart (handoff to Remy: a distinct code would be better).
 */
export function refreshErrorMessage(err, now = Date.now()) {
  if (err?.code === 'offline') return err.message;
  if (err?.status === 429) {
    const iso = /\d{4}-\d{2}-\d{2}T[\d:.]+Z/.exec(String(err.body?.message ?? err.message ?? ''));
    if (iso) {
      const hours = Math.max(1, Math.ceil((Date.parse(iso[0]) + COOLDOWN_HOURS * 3600_000 - now) / 3600_000));
      return `Not refreshed: You can refresh prices again in about ${hours} ${hours === 1 ? 'hour' : 'hours'}.`;
    }
    return 'Not refreshed: Today\u2019s BLS limit is used up. Try again tomorrow.';
  }
  if (err?.status === 502) return 'Not refreshed: The BLS service isn\u2019t responding. Try again later.';
  if (err?.status === 403) return 'Not refreshed: Only Circlo admins can refresh prices.';
  if (err?.status === 401) return 'Not refreshed: Your session ended. Log in again.';
  return 'Not refreshed: Something went wrong. Try again.';
}
