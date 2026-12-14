// History-API router (Nico). Real paths, not hash routes: email links and Google need /auth/* paths.
// Pure helpers (matchRoute, parseQuery, safeNext, gateFor, linkTarget) are unit tested in node;
// everything that touches window lives in startRouter.

const SUFFIX = ' · Circlo';

export function parseQuery(search) {
  const out = {};
  for (const [k, v] of new URLSearchParams(search || '')) out[k] = v;
  return out;
}

export function normalizePath(p) {
  let path = String(p || '/');
  if (!path.startsWith('/')) path = '/' + path;
  path = path.replace(/\/{2,}/g, '/');
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  return path;
}

function compile(route) {
  if (route.path === '*') return { ...route, keys: [], regex: /^.*$/ };
  const keys = [];
  const src = route.path
    .split('/')
    .map((seg) => {
      if (seg.startsWith(':')) { keys.push(seg.slice(1)); return '([^/]+)'; }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { ...route, keys, regex: new RegExp('^' + src + '$') };
}

export function compileRoutes(routes) {
  // The catch-all always goes last, whatever order it was listed in.
  const compiled = routes.map(compile);
  return [...compiled.filter((r) => r.path !== '*'), ...compiled.filter((r) => r.path === '*')];
}

function safeDecode(s) { try { return decodeURIComponent(s); } catch { return s; } }

export function matchRoute(compiled, pathname) {
  const path = normalizePath(pathname);
  for (const route of compiled) {
    const m = route.regex.exec(path);
    if (m) {
      const params = {};
      route.keys.forEach((k, i) => { params[k] = safeDecode(m[i + 1]); });
      return { route, params };
    }
  }
  return null;
}

// Only same-site paths are allowed as a "next" target (no open redirect).
export function safeNext(next, fallback = '/') {
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return fallback;
  if (/[\u0000-\u001f]/.test(next)) return fallback;
  if (/\/\/|(^|\/)\.\.?(\/|$|[?#])/.test(next)) return fallback;   // no '//' and no '.' or '..' segments
  return next;
}

// UX gate only. RLS and the function guard are the real checks.
export function gateFor(route, { session, profile } = {}) {
  const need = route?.auth || 'none';
  if (need === 'none') return 'ok';
  if (!session) return 'sign_in';
  if (need === 'user') return 'ok';
  if (need === 'business') return profile?.business_id ? 'ok' : 'need_business';
  if (need === 'super_admin') return profile?.role === 'super_admin' ? 'ok' : 'forbidden';
  return 'forbidden';
}

const FILE_EXT = /\.[a-z0-9]{1,12}$/i;

// Returns "/path?query#hash" for a link the router should handle, else null.
export function linkTarget(href, origin, basePath = '/') {
  let url;
  try { url = new URL(href, origin + basePath); } catch { return null; }
  if (url.origin !== origin) return null;
  if (url.pathname.startsWith('//')) return null;   // would parse as a protocol-relative URL in pushState
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/.netlify/')) return null;
  if (FILE_EXT.test(url.pathname)) return null;
  return url.pathname + url.search + url.hash;
}

// Where a signed-in user without a business is sent. `next` is percent-encoded so its own ? and & survive.
export function businessRedirect(path, search = '') {
  return '/business?next=' + encodeURIComponent(path + search);
}

export function titleFor(text) { return text ? text + SUFFIX : 'Circlo'; }

// ---------------------------------------------------------------------------------------------
// Browser part
// ---------------------------------------------------------------------------------------------
let state = null;

export function currentRoute() {
  return state ? { path: state.path, params: state.params, query: state.query } : { path: '/', params: {}, query: {} };
}

export function setTitle(text) { document.title = titleFor(text); }

export function onRouteChange(cb) {
  state?.listeners.add(cb);
  return () => state?.listeners.delete(cb);
}

export function navigate(path, { replace = false } = {}) {
  if (!state) { location.assign(path); return; }
  const target = linkTarget(path, location.origin, location.pathname);
  if (!target) { location.assign(path); return; }
  const same = target === location.pathname + location.search + location.hash;
  if (replace || same) history.replaceState({}, '', target); else history.pushState({}, '', target);
  return state.render({ focus: true });
}

function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v; else node.setAttribute(k, v);
  }
  for (const kid of kids) node.append(kid);
  return node;
}

function stateView({ title, body, actions = [] }) {
  const wrap = el('div', { class: 'state' }, el('h1', { class: 'state__title' }, title));
  if (body) wrap.append(el('p', { class: 'state__body' }, body));
  for (const a of actions) wrap.append(a);
  return wrap;
}

export function startRouter({
  root,
  routes,
  loadAuth = () => import('./auth.js'),
  loadSignIn = () => import('./pages/sign-in-sheet.js'),
} = {}) {
  if (!root) throw new Error('startRouter: root is required');
  if (state) return state.api;
  const compiled = compileRoutes(routes);
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  let token = 0;
  let cleanup = null;
  const s = (state = { path: '/', params: {}, query: {}, listeners: new Set(), render: null, api: null });

  async function context(route, path) {
    const wantsAuth = route.auth && route.auth !== 'none';
    // Auth pages finish their own session work; do not touch the session first.
    if (!wantsAuth && path.startsWith('/auth/')) return { session: null, profile: null };
    try {
      const auth = await loadAuth();
      const session = await auth.getSession();
      const profile = session ? await auth.getProfile() : null;
      return { session: session || null, profile: profile || null };
    } catch (err) {
      if (wantsAuth) throw err;           // cannot tell who the user is: show an error, do not redirect
      return { session: null, profile: null };
    }
  }

  function showLoading() {
    root.replaceChildren(el('div', { class: 'spinner', role: 'status' },
      el('span', { class: 'spinner__ring', 'aria-hidden': 'true' }), el('span', {}, 'Loading…')));
  }

  function showFailure(err) {
    console.error('route failed', err);
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const retry = el('button', { type: 'button', class: 'btn btn--primary' }, 'Try again');
    retry.addEventListener('click', () => s.render({ focus: true }));
    root.replaceChildren(stateView(offline
      ? { title: "You’re offline", body: "This page isn’t saved on your phone yet. Reconnect and try again.", actions: [retry] }
      : { title: "We couldn’t open this page", body: 'Something went wrong. Try again in a moment.', actions: [retry] }));
  }

  async function render({ focus = false } = {}, retried = false) {
    const my = ++token;
    if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
    const url = new URL(location.href);
    const path = normalizePath(url.pathname);
    const match = matchRoute(compiled, path);
    const route = match.route;
    s.path = path; s.params = match.params; s.query = parseQuery(url.search);
    setTitle(route.title);
    root.setAttribute('aria-busy', 'true');
    showLoading();
    try {
      const ctx = await context(route, path);
      if (my !== token) return;
      const gate = gateFor(route, ctx);
      if (gate === 'sign_in') {
        root.replaceChildren(stateView({ title: route.signInReason || 'Sign in to continue' }));
        const { openSignInSheet } = await loadSignIn();
        const ok = await openSignInSheet({ mode: 'login', next: path + url.search, reason: route.signInReason });
        if (my !== token) return;
        if (ok && !retried) return render({ focus }, true);
        if (path !== '/') return navigate('/', { replace: true });
        return render({ focus }, true);
      }
      if (gate === 'need_business') return navigate(businessRedirect(path, url.search), { replace: true });
      if (gate === 'forbidden') {
        root.replaceChildren(stateView({
          title: 'This page is for Circlo admins.',
          actions: [el('a', { class: 'btn btn--secondary', href: '/' }, 'Go to Browse')],
        }));
        return;
      }
      const mod = await route.load();
      if (my !== token) return;
      root.replaceChildren();
      const out = await mod.default(root, { params: s.params, query: s.query, session: ctx.session, profile: ctx.profile });
      if (my !== token) { if (typeof out === 'function') out(); return; }
      if (typeof out === 'function') cleanup = out;
    } catch (err) {
      if (my !== token) return;
      showFailure(err);
    } finally {
      if (my === token) {
        root.removeAttribute('aria-busy');
        if (focus) { window.scrollTo(0, 0); root.focus({ preventScroll: true }); }
        for (const cb of s.listeners) { try { cb(currentRoute()); } catch (e) { console.error(e); } }
      }
    }
  }
  s.render = render;

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const a = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download') || a.getAttribute('rel')?.includes('external')) return;
    const target = linkTarget(a.getAttribute('href'), location.origin, location.pathname);
    if (!target) return;
    const url = new URL(target, location.origin);
    if (url.pathname === location.pathname && url.search === location.search && url.hash) return; // in-page anchor
    event.preventDefault();
    navigate(target);
  });
  window.addEventListener('popstate', () => render({ focus: false }));

  s.api = { navigate, currentRoute, setTitle, onRouteChange };
  render({ focus: false });
  return s.api;
}
