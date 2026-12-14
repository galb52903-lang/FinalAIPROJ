// A tiny fake of public/js/ui/components.js for node tests of the page modules (Kit). Elements are plain
// objects with the few methods the pages use; no real DOM. Reuse it: import { createFakeUi } from this file.
//   const { ui, sheets, toasts } = createFakeUi();
//   await render(root, ctx, { ui, auth, navigate });
//   const el = findByText(root, 'Log out'); el.click();
export class FakeEl {
  constructor(tag, attrs = {}) {
    this.tag = tag; this.attrs = {}; this.children = []; this.listeners = {}; this.parent = null;
    this._text = null; this.focused = false;
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (/^on[A-Z]/.test(k)) this.addEventListener(k.slice(2).toLowerCase(), v);
      else this.attrs[k] = v === true ? '' : String(v);
    }
  }
  append(...kids) { for (const k of kids.flat(Infinity)) { if (k === null || k === undefined || k === false) continue; const node = typeof k === 'object' ? k : new FakeText(String(k)); node.parent = this; this.children.push(node); } }
  prepend(k) { if (!k) return; k.parent = this; this.children.unshift(k); }
  get textContent() { return this.children.map((c) => c.textContent).join('') + (this._text ?? ''); }
  set textContent(v) { this.children = []; this._text = String(v); }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  async dispatch(type, event = {}) {
    const e = { preventDefault() { e.defaultPrevented = true; }, stopPropagation() {}, target: this, ...event };
    for (const fn of this.listeners[type] ?? []) await fn(e);
    return e;
  }
  click() { return this.dispatch('click'); }
  submit() { return this.dispatch('submit'); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  focus() { this.focused = true; FakeEl.lastFocused = this; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  walk(fn) { fn(this); for (const c of this.children) c.walk?.(fn); }
  find(pred) { let hit = null; this.walk((n) => { if (!hit && n instanceof FakeEl && pred(n)) hit = n; }); return hit; }
  findAll(pred) { const out = []; this.walk((n) => { if (n instanceof FakeEl && pred(n)) out.push(n); }); return out; }
}
class FakeText { constructor(t) { this.t = t; } get textContent() { return this.t; } }

export const findByText = (root, text) => root.find((n) => n.children.length + (n._text ? 1 : 0) > 0 && n.textContent.trim() === text);
export const findButton = (root, label) => root.find((n) => (n.tag === 'button' || n.tag === 'a') && n.textContent.includes(label));
export const findById = (root, id) => root.find((n) => n.attrs.id === id);

export function createFakeUi() {
  const sheets = []; const toasts = [];
  const h = (tag, attrs, ...children) => { const el = new FakeEl(tag, attrs); el.append(children); return el; };
  const clear = (el) => { el.children = []; el._text = null; return el; };
  const button = ({ label, variant = 'primary', onClick, type = 'button', disabled = false, attrs = {} } = {}) => {
    const el = h('button', { type, disabled, 'data-variant': variant, ...attrs }, label);
    if (onClick) el.addEventListener('click', (e) => { if (el.getAttribute('aria-disabled') === 'true' || el.getAttribute('disabled') !== null) return undefined; return onClick(e); });
    el.setLoading = (on) => (on ? (el.setAttribute('aria-busy', 'true'), el.setAttribute('aria-disabled', 'true')) : (el.removeAttribute('aria-busy'), el.removeAttribute('aria-disabled')));
    return el;
  };
  const field = ({ id, label, type = 'text', value = '', required = false, hint, error, attrs = {} } = {}) => {
    const input = h('input', { id, type, ...attrs });
    input.val = value ?? '';
    const wrap = h('div', { class: 'field', 'data-field': id }, h('label', { for: id }, label), input);
    if (hint) wrap.append(h('p', null, hint));
    wrap.input = input; wrap.required = required; wrap.error = error ?? null;
    wrap.setError = (m) => { wrap.error = m; };
    wrap.setValue = (v) => { input.val = v; };
    wrap.value = () => input.val;
    return wrap;
  };
  const openSheet = ({ title, content, onClose }) => {
    const titleEl = h('h2', { class: 'sheet__title' }, title);
    const body = h('div', { class: 'sheet__content' });
    if (content) body.append(content);
    const el = h('div', { class: 'sheet' }, titleEl, body);
    const sheet = { el, body, titleEl, closed: false, close() { if (sheet.closed) return; sheet.closed = true; onClose?.(); } };
    sheets.push(sheet);
    return sheet;
  };
  const banner = (text, { tone = 'info' } = {}) => h('div', { class: `banner banner--${tone}`, role: tone === 'danger' ? 'alert' : null }, text);
  const ui = {
    h, clear, button, field, openSheet, banner,
    spinner: (label) => h('div', { role: 'status' }, label),
    showToast: (message, opts = {}) => { toasts.push({ message, ...opts }); },
    errorState: ({ title, onRetry } = {}) => { const el = h('div', { class: 'error-state' }, title); el.retry = onRetry; return el; },
    offlineState: ({ onRetry } = {}) => { const el = h('div', { class: 'offline-state' }, 'You need a connection'); el.retry = onRetry; return el; },
  };
  return { ui, sheets, toasts };
}
