// The sign-in sheet (Kit; flow and copy by Wren in docs/auth-screens-spec.md). A modal task, not a route:
//   openSignInSheet({ mode = 'login' | 'signup' | 'forgot', next, reason }) -> Promise<boolean>
// Resolves true when the user is signed in, false when they cancel or leave. Continue with Google leaves the
// page (it returns through /auth/callback), so that promise never resolves.
//
// Screens: login, signup, check-email, forgot, reset-sent. Labels are always visible, errors sit under the
// field with focus moved to the first one, paste is never blocked, Show/Hide comes from Sable's field().
import * as defaultUi from '../ui/components.js';
import * as defaultAuth from '../auth.js';
import { ensureAuthStyles, googleMark, focusField } from '../lib/auth-ui.js';

export const RESEND_SECONDS = 60; // Supabase allows one email to the same address a minute

const TITLES = {
  login: 'Sign in to Circlo',
  signup: 'Create your account',
  'check-email': 'Check your inbox',
  forgot: 'Reset your password',
  'reset-sent': 'Check your inbox',
};

export function openSignInSheet({ mode = 'login', next = '/', reason } = {}, deps = {}) {
  const ui = deps.ui ?? defaultUi;
  const auth = deps.auth ?? defaultAuth;
  const timers = deps.timers ?? { setInterval: (...a) => globalThis.setInterval(...a), clearInterval: (...a) => globalThis.clearInterval(...a) };
  const mark = deps.googleMark ?? (() => googleMark());
  const { h, clear, button, field } = ui;
  ensureAuthStyles();

  return new Promise((resolve) => {
    let settled = false;
    let countdown = null;
    let sheet = null;
    const state = { email: '', name: '' };

    const stopCountdown = () => { if (countdown) { timers.clearInterval(countdown); countdown = null; } };
    function finish(value) {
      if (settled) return;
      settled = true;
      stopCountdown();
      sheet?.close();
      resolve(value);
    }

    const titleEl = () => sheet.titleEl ?? sheet.el?.querySelector?.('.sheet__title');
    function show(name, data = {}) {
      stopCountdown();
      const content = screens[name](data);
      const title = name === 'login' ? (reason ?? TITLES.login) : TITLES[name];
      const t = titleEl();
      if (t) t.textContent = title;
      clear(sheet.body);
      sheet.body.append(content);
      t?.focus?.();
    }

    // ----- shared pieces -----
    const status = () => {
      const el = h('div', { class: 'auth__status' });
      el.set = (message, extra) => {
        clear(el);
        if (message) el.append(ui.banner(message, { tone: 'danger' }));
        if (extra) el.append(extra);
      };
      return el;
    };
    const links = (...children) => h('p', { class: 'auth__links' }, ...children);
    const linkBtn = (label, onClick) => button({ label, variant: 'plain', onClick });
    const emailField = (id, autocomplete) => field({
      id, label: 'Email', type: 'email', required: true, value: state.email,
      attrs: { autocomplete, inputmode: 'email', autocapitalize: 'none', spellcheck: 'false', name: 'email' },
    });
    // Field-level result handling: the message goes under the field and focus moves there; anything else goes in the banner.
    function showResult(r, fields, statusEl) {
      if (r.field && fields[r.field]) {
        fields[r.field].setError(r.message);
        focusField(fields[r.field]);
      } else {
        statusEl.set(r.message);
      }
    }
    const clearErrors = (fields, statusEl) => { Object.values(fields).forEach((f) => f.setError(null)); statusEl.set(null); };
    const busy = (btn) => btn.getAttribute?.('aria-busy') === 'true';

    // ----- screens -----
    const screens = {
      login() {
        const statusEl = status();
        const email = emailField('auth-email', 'username');
        const password = field({ id: 'auth-password', label: 'Password', type: 'password', required: true, attrs: { autocomplete: 'current-password', name: 'password' } });
        const submit = button({ label: 'Log in', type: 'submit', full: true });
        const fields = { email, password };

        const google = button({ label: 'Continue with Google', variant: 'secondary', full: true, onClick: async () => {
          if (busy(google)) return;
          google.setLoading(true);
          const r = await auth.signInWithGoogle(next);
          if (!r.ok) { google.setLoading(false); statusEl.set(r.message); }
        }, attrs: { class: 'btn btn--secondary btn--full auth__google' } });
        google.prepend?.(mark());

        const form = h('form', { class: 'auth__form', novalidate: true, onSubmit: async (event) => {
          event.preventDefault();
          if (busy(submit)) return;
          clearErrors(fields, statusEl);
          state.email = email.value().trim();
          submit.setLoading(true);
          const r = await auth.signIn({ email: state.email, password: password.value() });
          submit.setLoading(false);
          if (r.ok) return finish(true);
          if (r.code === 'email_not_confirmed') {
            const resend = linkBtn('Send again', async () => {
              resend.setLoading(true);
              const s = await auth.resendConfirmation(state.email);
              resend.setLoading(false);
              statusEl.set(s.ok ? null : s.message);
              if (s.ok) show('check-email', { email: state.email });
            });
            statusEl.set(r.message, resend);
            return;
          }
          showResult(r, fields, statusEl);
        } }, email, password, submit);

        return h('div', { class: 'auth' },
          statusEl, google,
          h('div', { class: 'auth__divider', role: 'separator' }, 'or'),
          form,
          links(linkBtn('Forgot password?', () => { state.email = email.value().trim(); show('forgot'); })),
          links('New to Circlo?', linkBtn('Create account', () => { state.email = email.value().trim(); show('signup'); })));
      },

      signup() {
        const statusEl = status();
        const name = field({ id: 'auth-name', label: 'Your name', required: true, value: state.name, attrs: { autocomplete: 'name', name: 'name' } });
        const email = emailField('auth-email', 'email');
        const password = field({
          id: 'auth-new-password', label: 'Password', type: 'password', required: true,
          hint: 'At least 10 characters, with letters and numbers. A passphrase works well.',
          attrs: { autocomplete: 'new-password', name: 'new-password' },
        });
        const submit = button({ label: 'Create account', type: 'submit', full: true });
        const fields = { email, password, name };
        const google = button({ label: 'Continue with Google', variant: 'secondary', full: true, onClick: async () => {
          if (busy(google)) return;
          google.setLoading(true);
          const r = await auth.signInWithGoogle(next);
          if (!r.ok) { google.setLoading(false); statusEl.set(r.message); }
        }, attrs: { class: 'btn btn--secondary btn--full auth__google' } });
        google.prepend?.(mark());

        const form = h('form', { class: 'auth__form', novalidate: true, onSubmit: async (event) => {
          event.preventDefault();
          if (busy(submit)) return;
          clearErrors(fields, statusEl);
          state.email = email.value().trim();
          state.name = name.value().trim();
          if (!state.name) { name.setError('Enter your name.'); focusField(name); return; }
          submit.setLoading(true);
          const r = await auth.signUp({ email: state.email, password: password.value(), displayName: state.name });
          submit.setLoading(false);
          if (!r.ok) return showResult(r, fields, statusEl);
          if (r.needsEmailConfirmation) return show('check-email', { email: state.email });
          finish(true);
        } }, name, email, password, submit);

        return h('div', { class: 'auth' },
          statusEl, google,
          h('div', { class: 'auth__divider', role: 'separator' }, 'or'),
          form,
          // Interim until real Terms and Privacy pages exist. Opens a new tab so the sheet and typed fields stay.
          h('p', { class: 'auth__legal' }, 'By creating an account you agree to the ',
            h('a', { href: '/policy', target: '_blank', rel: 'noopener noreferrer' }, 'listing policy'), '.'),
          links('Already have an account?', linkBtn('Log in', () => { state.email = email.value().trim(); show('login'); })));
      },

      'check-email': ({ email }) => {
        const statusEl = h('p', { class: 'auth__hint', role: 'status' }); // announces only "You can send again now"
        const resend = button({ label: `Send again in ${RESEND_SECONDS} s`, variant: 'plain', disabled: true, onClick: async () => {
          if (busy(resend)) return;
          resend.setLoading(true);
          const r = await auth.resendConfirmation(email);
          resend.setLoading(false);
          if (!r.ok) { statusEl.textContent = r.message; return; }
          statusEl.textContent = 'We sent it again. Check your inbox.';
          startCountdown();
        } });
        const startCountdown = () => {
          stopCountdown();
          let left = RESEND_SECONDS;
          resend.setAttribute('disabled', '');
          resend.textContent = `Send again in ${left} s`;
          countdown = timers.setInterval(() => {
            left -= 1;
            if (left > 0) { resend.textContent = `Send again in ${left} s`; return; }
            stopCountdown();
            resend.removeAttribute('disabled');
            resend.textContent = 'Send again';
            statusEl.textContent = 'You can send again now.';
          }, 1000);
        };
        startCountdown();
        return h('div', { class: 'auth' },
          h('p', { class: 'auth__lead' }, 'We sent a link to ', h('strong', null, email), '. Open it on any device to confirm your email.'),
          button({ label: 'Done', full: true, onClick: () => finish(false) }),
          statusEl,
          links(resend),
          links('Wrong email?', linkBtn('Start again', () => { state.email = email; show('signup'); })));
      },

      forgot() {
        const statusEl = status();
        const email = emailField('auth-reset-email', 'email');
        const submit = button({ label: 'Send reset link', type: 'submit', full: true });
        const form = h('form', { class: 'auth__form', novalidate: true, onSubmit: async (event) => {
          event.preventDefault();
          if (busy(submit)) return;
          clearErrors({ email }, statusEl);
          state.email = email.value().trim();
          submit.setLoading(true);
          const r = await auth.sendPasswordReset(state.email);
          submit.setLoading(false);
          if (!r.ok) return showResult(r, { email }, statusEl);
          show('reset-sent', { message: r.message });
        } }, email, submit);
        return h('div', { class: 'auth' }, statusEl, form, links(linkBtn('Back to log in', () => { state.email = email.value().trim(); show('login'); })));
      },

      'reset-sent': ({ message }) => h('div', { class: 'auth' },
        h('p', { class: 'auth__lead', role: 'status' }, message ?? 'If an account uses that email, we’ve sent a link to reset your password.'),
        button({ label: 'Done', full: true, onClick: () => finish(false) }),
        links(linkBtn('Back to log in', () => show('login')))),
    };

    const first = screens[mode] ? mode : 'login';
    sheet = ui.openSheet({
      title: first === 'login' ? (reason ?? TITLES.login) : TITLES[first],
      content: null,
      onClose: () => finish(false),
    });
    show(first);
  });
}
