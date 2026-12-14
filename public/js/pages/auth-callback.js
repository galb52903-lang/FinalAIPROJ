// /auth/callback (Kit). Continue with Google returns here. With PKCE, supabase-js exchanges the ?code= by
// itself when the client starts (detectSessionInUrl), so this page only waits for the session, then goes on.
// Errors come back as error_code / error_description in the query or the #fragment.
import * as defaultUi from '../ui/components.js';
import * as defaultAuth from '../auth.js';
import { ensureAuthStyles } from '../lib/auth-ui.js';

export const WAIT_MS = 8000;

// Resolves with the session, or null if none shows up in time.
export async function waitForSession(auth, { timeoutMs = WAIT_MS, timers = { setTimeout: (...a) => globalThis.setTimeout(...a), clearTimeout: (...a) => globalThis.clearTimeout(...a) } } = {}) {
  const existing = await auth.getSession();
  if (existing) return existing;
  return new Promise((resolve) => {
    let unsubscribe = () => {};
    const timer = timers.setTimeout(() => { unsubscribe(); resolve(null); }, timeoutMs);
    unsubscribe = auth.onAuthChange((session) => {
      if (!session) return;
      timers.clearTimeout(timer);
      unsubscribe();
      resolve(session);
    });
  });
}

export default async function render(root, { query = {} } = {}, deps = {}) {
  const ui = deps.ui ?? defaultUi;
  const auth = deps.auth ?? defaultAuth;
  const navigate = deps.navigate ?? ((...a) => import('../router.js').then((m) => m.navigate(...a)));
  const openSheet = deps.openSignInSheet ?? ((...a) => import('./sign-in-sheet.js').then((m) => m.openSignInSheet(...a)));
  const href = deps.href ?? globalThis.location?.href ?? 'https://circlo.invalid/auth/callback';
  const { h, clear, button, spinner } = ui;
  ensureAuthStyles();
  let alive = true;

  function view(title, ...children) {
    const heading = h('h1', { tabindex: '-1' }, title);
    clear(root);
    root.append(h('section', { class: 'auth-page' }, heading, ...children));
    return heading;
  }

  function failure(message, next) {
    view('We couldn’t sign you in',
      h('p', { role: 'alert' }, message),
      button({ label: 'Try again', full: true, onClick: async () => {
        const r = await auth.signInWithGoogle(next);
        if (!r.ok) failure(r.message, next);
      } }),
      button({ label: 'Log in with email instead', variant: 'secondary', full: true, onClick: async () => {
        await navigate('/', { replace: true });
        openSheet({ mode: 'login', next, reason: 'Sign in to Circlo' });
      } })).focus?.();
  }

  // Read before anything else: takeNext also clears the saved path.
  const next = auth.takeNext(query.next ?? '/');
  const errCode = auth.readAuthError ? auth.readAuthError(new URL(href)) : null;
  if (errCode) return failure(auth.COPY?.[errCode] ?? auth.COPY?.generic ?? 'Something went wrong. Try again.', next);

  view('Signing you in…', spinner('Signing you in…'));
  const session = await waitForSession(auth, deps.wait);
  if (!alive) return undefined;
  if (!session) return failure(auth.COPY?.bad_code_verifier ?? 'Finish signing in on the same browser where you started.', next);
  await auth.getProfile({ refresh: true });
  await navigate(next, { replace: true });
  return () => { alive = false; };
}
