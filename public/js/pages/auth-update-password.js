// /auth/update-password (Kit). Reached after /auth/confirm?type=recovery, which signs the user in with the
// one-time token. Sets the new password with updateUser. Rule: at least 10 characters with letters and digits.
import * as defaultUi from '../ui/components.js';
import * as defaultAuth from '../auth.js';
import { ensureAuthStyles, focusField } from '../lib/auth-ui.js';

export default async function render(root, _ctx = {}, deps = {}) {
  const ui = deps.ui ?? defaultUi;
  const auth = deps.auth ?? defaultAuth;
  const navigate = deps.navigate ?? ((...a) => import('../router.js').then((m) => m.navigate(...a)));
  const openSheet = deps.openSignInSheet ?? ((...a) => import('./sign-in-sheet.js').then((m) => m.openSignInSheet(...a)));
  const { h, clear, button, field } = ui;
  ensureAuthStyles();

  const heading = h('h1', { id: 'auth-update-title', tabindex: '-1' }, 'Choose a new password');
  const page = (...children) => { clear(root); root.append(h('section', { class: 'auth-page', 'aria-labelledby': 'auth-update-title' }, heading, ...children)); heading.focus?.(); };

  const session = await auth.getSession();
  if (!session) {
    page(h('p', { role: 'alert' }, auth.COPY?.otp_expired ?? 'That link has expired or was already used. Request a new one.'),
      button({ label: 'Send a new link', full: true, onClick: async () => { await navigate('/', { replace: true }); openSheet({ mode: 'forgot', reason: 'Sign in to Circlo' }); } }));
    return undefined;
  }

  const status = h('div', { class: 'auth__status' });
  const password = field({
    id: 'auth-update-password', label: 'New password', type: 'password', required: true,
    hint: 'At least 10 characters, with letters and numbers.',
    attrs: { autocomplete: 'new-password', name: 'new-password' },
  });
  const save = button({ label: 'Save password', type: 'submit', full: true });
  const form = h('form', { class: 'auth__form', novalidate: true, onSubmit: async (event) => {
    event.preventDefault();
    if (save.getAttribute('aria-busy') === 'true') return;
    password.setError(null);
    clear(status);
    save.setLoading(true);
    const r = await auth.updatePassword(password.value());
    save.setLoading(false);
    if (!r.ok) {
      if (r.field === 'password') { password.setError(r.message); focusField(password); } else status.append(ui.banner(r.message, { tone: 'danger' }));
      return;
    }
    ui.showToast('Password updated.', { tone: 'success' });
    await navigate('/', { replace: true });
  } }, password, save);

  page(status, form);
  return undefined;
}
