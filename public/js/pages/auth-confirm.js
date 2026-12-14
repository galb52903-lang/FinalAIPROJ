// /auth/confirm?token_hash=…&type=email|recovery (Kit). The link in Circlo's email templates lands here.
// verifyOtp runs only when the user taps the button, never on page load: mail scanners that open links
// would otherwise use up the one-time token. Works on any device (no PKCE verifier needed).
import * as defaultUi from '../ui/components.js';
import * as defaultAuth from '../auth.js';
import { ensureAuthStyles } from '../lib/auth-ui.js';

export const COPY = {
  email: { title: 'Confirm your email', body: 'Tap Confirm to finish creating your Circlo account.', action: 'Confirm' },
  recovery: { title: 'Reset your password', body: 'Tap Continue to choose a new password.', action: 'Continue' },
};

const EMAIL_EXPIRED = 'That link has expired or was already used. Log in and we’ll send you a new one.';

export default async function render(root, { query = {} } = {}, deps = {}) {
  const ui = deps.ui ?? defaultUi;
  const auth = deps.auth ?? defaultAuth;
  const navigate = deps.navigate ?? ((...a) => import('../router.js').then((m) => m.navigate(...a)));
  const openSheet = deps.openSignInSheet ?? ((...a) => import('./sign-in-sheet.js').then((m) => m.openSignInSheet(...a)));
  const href = deps.href ?? globalThis.location?.href ?? 'https://circlo.invalid/auth/confirm';
  const { h, clear, button } = ui;
  ensureAuthStyles();

  const type = query.type ?? new URL(href).searchParams.get('type');
  const copy = COPY[type];

  function view(...children) {
    const heading = h('h1', { id: 'auth-confirm-title', tabindex: '-1' }, children.shift());
    clear(root);
    root.append(h('section', { class: 'auth-page', 'aria-labelledby': 'auth-confirm-title' }, heading, ...children));
    heading.focus?.();
  }

  function failure(message, newLinkMode, reason = 'Sign in to Circlo') {
    view('We couldn’t confirm that link',
      h('p', { role: 'alert' }, message),
      button({ label: 'Send a new link', full: true, onClick: async () => { await navigate('/', { replace: true }); openSheet({ mode: newLinkMode, reason }); } }));
  }

  if (!copy) return failure(EMAIL_EXPIRED, 'login', 'Log in to get a new confirmation link');

  const action = button({ label: copy.action, full: true, onClick: async () => {
    if (action.getAttribute('aria-busy') === 'true') return;
    action.setLoading(true);
    const r = await auth.confirmFromEmailLink(href);
    if (!r.ok) {
      if (type === 'recovery') return failure(r.message, 'forgot');
      return failure(EMAIL_EXPIRED, 'login', 'Log in to get a new confirmation link');
    }
    if (type === 'email') ui.showToast('Email confirmed. Welcome to Circlo.', { tone: 'success' });
    await navigate(r.next, { replace: true });
  } });
  view(copy.title, h('p', null, copy.body), action);
}
