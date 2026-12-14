// Circlo UI components (Sable). Safe DOM only: text goes in through textContent / text nodes,
// never innerHTML. h() refuses innerHTML/outerHTML, string event handlers and script-like URLs.
// Styles live in public/css/{tokens,base,glass,components}.css.

const SVG_NS = 'http://www.w3.org/2000/svg';
const SAFE_URL = /^(?:https?:|mailto:|tel:|blob:|\/(?!\/)|#|\?|\.{1,2}\/|[a-z0-9_-]+(?:[/?#]|$))/i;
const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'poster', 'srcset']);

/** Create an element. attrs: class, dataset {}, style {} (custom props allowed), on<Event> functions, aria-*, booleans. */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class' || key === 'className') el.className = String(value);
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'style' && typeof value === 'object') {
      for (const [p, v] of Object.entries(value)) p.startsWith('--') ? el.style.setProperty(p, String(v)) : (el.style[p] = String(v));
    } else if (key === 'innerHTML' || key === 'outerHTML' || key === 'srcdoc') {
      throw new Error(`h(): ${key} is not allowed`);
    } else if (key.startsWith('on')) {
      if (typeof value !== 'function') throw new Error(`h(): ${key} must be a function`);
      el.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (URL_ATTRS.has(key) && !SAFE_URL.test(String(value).trim())) {
      throw new Error(`h(): unsafe URL in ${key}`);
    } else el.setAttribute(key, value === true ? '' : String(value));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

// ---- Icons: 24x24 stroke paths, built with createElementNS (static data, no markup parsing) ----
const ICONS = {
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  alert: ['M12 3.5l9.5 16.5h-19z', 'M12 10v4.5', 'M12 17.2v.1'],
  info: ['M12 21a9 9 0 100-18 9 9 0 000 18z', 'M12 11v5.5', 'M12 7.8v.1'],
  shield: ['M12 3l8 3v5.5c0 4.5-3.2 8.2-8 9.5-4.8-1.3-8-5-8-9.5V6z', 'M8.5 12l2.5 2.5 4.5-5'],
  leaf: ['M5 19c0-8 5-13 14-14 0 9-5 14-13 14', 'M5 19c2-4 5-7 9-9'],
  'trend-down': ['M4 7l6 6 3-3 7 7', 'M20 12v5h-5'],
  'trend-flat': ['M4 12h16', 'M16 8l4 4-4 4'],
  'trend-up': ['M4 17l6-6 3 3 7-7', 'M20 12V7h-5'],
  'wifi-off': ['M3 3l18 18', 'M8.5 16.5a5 5 0 017 0', 'M5 12.5a10 10 0 014-2.5', 'M12 20v.1'],
  x: ['M6 6l12 12', 'M18 6L6 18'],
  chevron: ['M9 5l7 7-7 7'],
  box: ['M3.5 7.5L12 3l8.5 4.5v9L12 21l-8.5-4.5z', 'M3.5 7.5L12 12l8.5-4.5', 'M12 12v9'],
  metal: ['M4 8h16v8H4z', 'M8 8v8', 'M16 8v8'],
  wood: ['M12 3c4 3 6 6 6 9a6 6 0 01-12 0c0-3 2-6 6-9z', 'M12 21v-9'],
  plastic: ['M9 3h6v3l2 3v12H7V9l2-3z', 'M7 13h10'],
  glass: ['M7 3h10l-1 7a4 4 0 01-8 0z', 'M12 14v6', 'M8.5 20h7'],
  textile: ['M5 5l7 4 7-4', 'M5 5v14l7-4 7 4V5', 'M12 9v10'],
  paper: ['M7 3h7l4 4v14H7z', 'M14 3v4h4', 'M10 12h5', 'M10 16h5'],
  chemical: ['M9 3h6', 'M10 3v6l-5 9a2 2 0 002 3h10a2 2 0 002-3l-5-9V3', 'M8 15h8'],
  electronics: ['M7 7h10v10H7z', 'M10 3v4', 'M14 3v4', 'M10 17v4', 'M14 17v4', 'M3 10h4', 'M3 14h4', 'M17 10h4', 'M17 14h4'],
  concrete: ['M3 18h18', 'M5 18v-6l4-3 4 3v6', 'M13 18v-9l4-3 4 3v9'],
  tag: ['M3 12V4h8l10 10-8 8z', 'M7.5 8.5v.1'],
};

/** Decorative by default (aria-hidden). Pass label for a standalone meaningful icon. */
export function icon(name, { label } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('focusable', 'false');
  if (label) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label); } else svg.setAttribute('aria-hidden', 'true');
  for (const d of ICONS[name] || ICONS.box) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

let uid = 0;
const nextId = (prefix) => `${prefix}-${++uid}`;

// ---- Buttons ----
/** variant: primary | secondary | plain | destructive. With href it renders a link styled as a button.
 *  Returned element has setLoading(bool) (aria-busy + aria-disabled, stays focusable). */
export function button({ label, variant = 'primary', onClick, type = 'button', disabled = false, href, icon: iconName, full = false, attrs = {} } = {}) {
  const cls = `btn btn--${variant}${full ? ' btn--full' : ''}`;
  const el = href ? h('a', { class: cls, href, ...attrs }) : h('button', { class: cls, type, disabled, ...attrs });
  if (iconName) el.append(icon(iconName));
  el.append(document.createTextNode(label ?? ''));
  if (onClick) {
    el.addEventListener('click', (event) => {
      if (el.getAttribute('aria-disabled') === 'true') { event.preventDefault(); return; }
      onClick(event);
    });
  }
  el.setLoading = (on) => {
    if (on) { el.setAttribute('aria-busy', 'true'); el.setAttribute('aria-disabled', 'true'); }
    else { el.removeAttribute('aria-busy'); el.removeAttribute('aria-disabled'); }
  };
  return el;
}

// ---- Form fields ----
/** Visible label always. Returned wrapper exposes .input, setError(msg|null), setValue(v), value().
 *  Password fields get a Show/Hide toggle; paste is never blocked. type 'textarea' supported. */
export function field({ id = nextId('f'), label, type = 'text', value = '', required = false, hint, error, attrs = {} } = {}) {
  const hintId = `${id}-hint`;
  const errId = `${id}-err`;
  const isArea = type === 'textarea';
  const input = isArea ? h('textarea', { class: 'input', id, rows: 4 }) : h('input', { class: 'input', id, type });
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on') && typeof v === 'function') input.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== null && v !== undefined && v !== false && k !== 'innerHTML') input.setAttribute(k, v === true ? '' : String(v));
  }
  input.value = value ?? '';
  if (required) { input.required = true; input.setAttribute('aria-required', 'true'); }
  const labelEl = h('label', { class: 'field__label', for: id }, label, required ? h('span', { class: 'visually-hidden' }, ' (required)') : null);
  const control = h('div', { class: 'field__control' }, input);
  const wrap = h('div', { class: 'field' }, labelEl, control);
  const hintEl = hint ? h('p', { class: 'field__hint', id: hintId }, hint) : null;
  if (hintEl) wrap.append(hintEl);

  if (type === 'password') {
    wrap.classList.add('field--has-toggle');
    const toggle = h('button', { class: 'field__toggle', type: 'button', 'aria-controls': id, 'aria-pressed': 'false' }, 'Show');
    toggle.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      toggle.textContent = show ? 'Hide' : 'Show';
      toggle.setAttribute('aria-pressed', String(show));
    });
    control.append(toggle);
  }

  let errEl = null;
  const describe = () => input.setAttribute('aria-describedby', [hintEl && hintId, errEl && errId].filter(Boolean).join(' ')) ;
  wrap.setError = (message) => {
    if (errEl) { errEl.remove(); errEl = null; }
    if (message) {
      errEl = h('p', { class: 'field__error', id: errId, role: 'alert' }, icon('alert'), h('span', null, message));
      wrap.append(errEl);
      input.setAttribute('aria-invalid', 'true');
    } else input.removeAttribute('aria-invalid');
    describe();
  };
  wrap.setValue = (v) => { input.value = v ?? ''; };
  wrap.value = () => input.value;
  wrap.input = input;
  if (error) wrap.setError(error); else describe();
  if (!hintEl && !errEl) input.removeAttribute('aria-describedby');
  return wrap;
}

/** options: [{ value, label }] or strings. */
export function select({ id = nextId('s'), label, options = [], value, required = false, attrs = {} } = {}) {
  const input = h('select', { class: 'input', id, required, ...attrs });
  for (const opt of options) {
    const o = typeof opt === 'object' ? opt : { value: opt, label: opt };
    const el = h('option', { value: o.value }, o.label);
    if (value !== undefined && String(o.value) === String(value)) el.selected = true;
    input.append(el);
  }
  const wrap = h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, label), h('div', { class: 'field__control' }, input));
  wrap.input = input;
  wrap.value = () => input.value;
  return wrap;
}

// ---- Sheet (modal task). Chrome is glass; body is opaque content. ----
let openSheets = 0;
/** Focus moves to the title; Escape and Cancel close; focus is trapped; background is inert; focus returns on close. */
export function openSheet({ title, content, onClose, cancelLabel = 'Cancel' } = {}) {
  const opener = document.activeElement;
  const titleId = nextId('sheet-title');
  const titleEl = h('h2', { class: 'sheet__title', id: titleId, tabindex: '-1' }, title);
  const cancel = h('button', { class: 'btn btn--plain sheet__cancel', type: 'button' }, cancelLabel);
  const body = h('div', { class: 'sheet__content' });
  if (content) append(body, [content]);
  const panel = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    h('div', { class: 'sheet__bar' }, cancel, titleEl, h('span')), body);
  const overlay = h('div', { class: 'sheet-overlay' }, panel);
  const inerted = [...document.body.children].filter((n) => !n.classList.contains('toast-region'));
  inerted.forEach((n) => n.setAttribute('inert', ''));
  document.body.append(overlay);
  document.body.style.overflow = 'hidden';
  openSheets += 1;
  let closed = false;

  const focusables = () => [...panel.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')];
  function onKey(event) {
    if (event.key === 'Escape') { event.stopPropagation(); close(); return; }
    if (event.key !== 'Tab') return;
    const items = focusables();
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === titleEl)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  function close() {
    if (closed) return;
    closed = true;
    overlay.removeEventListener('keydown', onKey);
    overlay.remove();
    inerted.forEach((n) => n.removeAttribute('inert'));
    openSheets = Math.max(0, openSheets - 1);
    if (!openSheets) document.body.style.overflow = '';
    if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
    if (typeof onClose === 'function') onClose();
  }
  overlay.addEventListener('keydown', onKey);
  cancel.addEventListener('click', close);
  overlay.addEventListener('pointerdown', (event) => { if (event.target === overlay) close(); });
  titleEl.focus();
  /** Swap the title (multi-step sheets such as sign-in to create account) and move focus to it so screen readers announce the new step. */
  const setTitle = (text) => { titleEl.textContent = text; titleEl.focus(); };
  return { close, setTitle, el: panel, body };
}

// ---- Toast: role=status, polite, never steals focus ----
function toastRegion() {
  let region = document.querySelector('.toast-region');
  if (!region) {
    region = h('div', { class: 'toast-region', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'false' });
    document.body.append(region);
  }
  return region;
}
/** tone: info | success | error. Auto-dismisses after 5 s (8 s for errors); hover or focus pauses it. */
export function showToast(message, { tone = 'info' } = {}) {
  const iconName = tone === 'success' ? 'check' : tone === 'error' ? 'alert' : 'info';
  const el = h('div', { class: `toast toast--${tone}` }, icon(iconName), h('span', null, message));
  toastRegion().append(el);
  let timer;
  const start = () => { timer = setTimeout(() => el.remove(), tone === 'error' ? 8000 : 5000); };
  el.addEventListener('mouseenter', () => clearTimeout(timer));
  el.addEventListener('mouseleave', start);
  start();
  return el;
}

// ---- States ----
export function emptyState({ title, body, action, iconName = 'box' } = {}) {
  return h('section', { class: 'state' },
    h('span', { class: 'state__icon' }, icon(iconName)),
    h('h2', { class: 'state__title' }, title),
    body ? h('p', { class: 'state__body' }, body) : null,
    action || null);
}

/** Error with a retry action. onRetry optional. */
export function errorState({ title = 'Something went wrong', body = 'Check your connection and try again.', onRetry, retryLabel = 'Try again' } = {}) {
  return h('section', { class: 'state', role: 'alert' },
    h('span', { class: 'state__icon' }, icon('alert')),
    h('h2', { class: 'state__title' }, title),
    h('p', { class: 'state__body' }, body),
    onRetry ? button({ label: retryLabel, variant: 'secondary', onClick: onRetry }) : null);
}

/** Offline notice for screens that need a connection. */
export function offlineState({ title = 'You need a connection', body = 'Connect to the internet and try again.', onRetry } = {}) {
  const s = errorState({ title, body, onRetry });
  s.querySelector('.state__icon').replaceChildren(icon('wifi-off'));
  return s;
}

export function spinner(label = 'Loading') {
  return h('div', { class: 'spinner', role: 'status' }, h('span', { class: 'spinner__ring', 'aria-hidden': 'true' }), h('span', null, label));
}

/** Placeholder rows while a list loads. */
export function loadingState(rows = 3, label = 'Loading') {
  const list = h('div', { class: 'skeleton', 'aria-hidden': 'true' });
  for (let i = 0; i < rows; i += 1) list.append(h('div', { class: 'skeleton__row' }));
  return h('div', null, h('span', { class: 'visually-hidden', role: 'status' }, label), list);
}

export function banner(text, { tone = 'info', role } = {}) {
  const iconName = tone === 'success' ? 'check' : tone === 'info' ? 'info' : 'alert';
  return h('div', { class: `banner banner--${tone}`, role: role || (tone === 'danger' ? 'alert' : null) }, icon(iconName), h('span', null, text));
}

// ---- Badges and chips (always text + icon; colour is secondary) ----
/** tone: neutral | info | success | warning | danger | accent. */
export function badge(text, tone = 'neutral', { iconName } = {}) {
  return h('span', { class: `badge${tone === 'neutral' ? '' : ` badge--${tone}`}` }, iconName ? icon(iconName) : null, text);
}

/** Hazard flag: always shows words. Pass pending=true when it is awaiting review. */
export function hazardBadge({ pending = false } = {}) {
  return badge(pending ? 'Hazard review pending' : 'Hazard flagged', 'warning', { iconName: 'alert' });
}

/** verification: 'none' | 'email' | 'verified' (businesses.verification). 'none' renders nothing. */
export function verifiedBadge(verification) {
  if (verification === 'verified') return badge('Verified business', 'success', { iconName: 'shield' });
  if (verification === 'email') return badge('Email confirmed', 'info', { iconName: 'check' });
  return null;
}

/** insight: { label: 'below'|'typical'|'above'|null, ppiChangePct }. Returns null when there is no label. */
export function insightChip(insight) {
  if (!insight || !insight.label) return null;
  const map = {
    below: ['Below typical price', 'success', 'trend-down'],
    typical: ['Typical price', 'neutral', 'trend-flat'],
    above: ['Above typical price', 'warning', 'trend-up'],
  };
  const [text, tone, iconName] = map[insight.label] || map.typical;
  const pct = Number.isFinite(insight.ppiChangePct ?? insight.ppi_change_pct)
    ? ` (index ${(insight.ppiChangePct ?? insight.ppi_change_pct) >= 0 ? '+' : ''}${(insight.ppiChangePct ?? insight.ppi_change_pct).toFixed(1)}% a year)` : '';
  return badge(text + pct, tone, { iconName });
}

/** tons: metric tons CO2e, or null. Wording fixed by the HIG skill: "≈ 2.4 t CO2e avoided (estimate)". */
export function co2eChip(tons) {
  if (!Number.isFinite(tons)) return null;
  const n = tons >= 10 ? tons.toFixed(0) : tons >= 1 ? tons.toFixed(1) : tons.toFixed(2);
  return badge(`≈ ${n} t CO2e avoided (estimate)`, 'accent', { iconName: 'leaf' });
}

const CATEGORY_ICONS = [
  [/metal|steel|alumin|copper|iron|brass/i, 'metal'], [/wood|lumber|pallet|timber/i, 'wood'], [/plastic|poly|resin|pvc/i, 'plastic'],
  [/glass/i, 'glass'], [/textile|fabric|cloth/i, 'textile'], [/paper|card|pulp/i, 'paper'], [/chem|solvent|acid/i, 'chemical'],
  [/electr|circuit|cable|wire/i, 'electronics'], [/concrete|brick|stone|aggregate/i, 'concrete'],
];
/** Category label with an icon. Neutral colour on purpose: the words and icon carry the meaning. */
export function categoryBadge(category) {
  const found = CATEGORY_ICONS.find(([re]) => re.test(category || ''));
  return badge(category || 'Other', 'neutral', { iconName: found ? found[1] : 'tag' });
}

/** "Match 82" with a short reason list (HIG skill). reasons: string[]. */
export function matchScore(score, reasons = []) {
  const n = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  return h('div', { class: 'match' },
    h('span', { class: 'match__score' }, `Match ${n}`),
    reasons.length ? h('ul', { class: 'match__reasons' }, reasons.slice(0, 4).map((r) => h('li', null, r))) : null);
}

// ---- Cards and rows (content layer: opaque, never glass) ----
/** media: Node (e.g. <img alt>) or null; meta: string | Node | array; chips: Node[]; href makes the whole card a link
 *  through the title (one tab stop, one accessible name). */
export function card({ media, title, meta, href, chips, headingLevel = 3 } = {}) {
  const titleEl = h(`h${headingLevel}`, { class: 'card__title' }, href ? h('a', { href }, title) : title);
  const metaItems = [].concat(meta ?? []).filter(Boolean);
  return h('article', { class: 'card' },
    media ? h('div', { class: 'card__media' }, media) : null,
    h('div', { class: 'card__body' },
      titleEl,
      ...metaItems.map((m) => h('p', { class: 'card__meta' }, m)),
      chips && chips.filter(Boolean).length ? h('div', { class: 'card__chips' }, chips.filter(Boolean)) : null));
}

/** Grouped list container: listGroup([row, row]) or listGroup(items, { label }). */
export function listGroup(rows, { label } = {}) {
  return h('ul', { class: 'list', 'aria-label': label || null }, rows.map((r) => h('li', null, r)));
}

/** Row: leading Node, title, subtitle, trailing Node/text, href, unread (adds a hidden "Unread:" prefix and a dot badge). */
export function listRow({ leading, title, subtitle, trailing, href, unread = false } = {}) {
  return h('div', { class: `list-row${unread ? ' list-row--unread' : ''}` },
    leading || null,
    h('div', { class: 'list-row__main' },
      h('p', { class: 'list-row__title' }, href ? h('a', { href }, title) : title),
      subtitle ? h('p', { class: 'list-row__sub' }, subtitle) : null),
    h('div', { class: 'list-row__trail' }, unread ? badge('New', 'accent') : null, trailing || null, href ? icon('chevron') : null));
}
