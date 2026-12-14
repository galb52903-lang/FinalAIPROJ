// Worked example: Circlo's browser auth layer on supabase-js (email + password, Continue with Google,
// forgot password, sign out). The Supabase client is INJECTED, so this runs in node --test without a
// network or keys. In the app: createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, browserClientOptions()).
//
// Sources (retrieved 2026-12-14, notes in ../docs/):
//   supabase.com/docs/reference/javascript/{initializing, auth-signup, auth-signinwithpassword,
//     auth-signinwithoauth, auth-resetpasswordforemail, auth-updateuser, auth-signout, auth-onauthstatechange}
//   supabase.com/docs/guides/auth/{passwords, redirect-urls, sessions/pkce-flow, social-login/auth-google,
//     auth-email-templates, debugging/error-codes}

// ---------- client set-up ----------
// PKCE: the browser receives ?code= (exchanged automatically by detectSessionInUrl) instead of tokens in
// the URL fragment. The code is valid 5 minutes, once, and only in the browser that started the flow.
export function browserClientOptions() {
  return { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true } };
}

// The browser may only ever hold the publishable key. A secret key (sb_secret_…) or a legacy
// service_role JWT bypasses RLS and must never reach the page.
export function assertPublishableKey(key) {
  if (typeof key !== 'string' || !key.startsWith('sb_publishable_')) {
    throw new Error('Use the Supabase publishable key (sb_publishable_…) in the browser');
  }
  return key;
}

// ---------- redirects ----------
// Only our own origins (the Netlify site and localhost:8888 for `netlify dev`). The same URLs must be in
// Supabase > Authentication > URL Configuration > Redirect URLs, or Supabase falls back to the Site URL.
// `next` must be a same-site path, never "//evil.example" (open redirect).
export function safeNext(next) {
  return typeof next === 'string' && /^\/(?![/\\])[\w\-./?=&%]*$/.test(next) ? next : '/';
}
export function redirectUrl(origin, path, allowedOrigins) {
  if (!allowedOrigins.includes(origin)) throw new Error(`Origin not allowed for auth redirects: ${origin}`);
  return new URL(safeNext(path), origin).toString();
}

// ---------- user-facing errors (copy from Wren's auth spec, docs/auth-screens-spec.md) ----------
// Codes from supabase.com/docs/guides/auth/debugging/error-codes. Never show raw server text.
const COPY = {
  invalid_credentials: 'That email and password don’t match. Try again, or reset your password.',
  email_not_confirmed: 'Confirm your email first. Check your inbox for the link we sent.',
  user_already_exists: 'If that email is new, check your inbox for a confirmation link. If you already have an account, log in.',
  email_exists: 'If that email is new, check your inbox for a confirmation link. If you already have an account, log in.',
  weak_password: 'Choose a longer password: at least 10 characters, with a mix of letters, numbers and symbols.',
  same_password: 'Choose a password you haven’t used here before.',
  over_email_send_rate_limit: 'We’ve sent too many emails just now. Wait a few minutes and try again.',
  over_request_rate_limit: 'Too many attempts. Wait a few minutes and try again.',
  signup_disabled: 'New sign-ups are paused right now.',
  email_address_invalid: 'Enter a valid email address.',
  email_address_not_authorized: 'We can’t send email to that address yet. Contact Circlo support.',
  provider_disabled: 'Google sign-in isn’t available right now. Use email and password.',
  otp_expired: 'That link has expired or was already used. Request a new one.',
  flow_state_expired: 'Sign-in took too long. Start again.',
  flow_state_not_found: 'Finish signing in on the same browser where you started.',
  bad_code_verifier: 'Finish signing in on the same browser where you started.',
  session_not_found: 'You’ve been signed out. Log in again.',
  reauthentication_needed: 'For your security, log in again before changing your password.',
  validation_failed: 'Check the highlighted fields and try again.',
};
export function friendlyError(error) {
  if (!error) return null;
  return COPY[error.code] ?? 'Something went wrong. Check your connection and try again.';
}

const MIN_PASSWORD = 10; // client-side hint only; the real rule is in Supabase Auth settings
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// ---------- the auth API used by the screens ----------
export function makeAuth(supabase, { origin, allowedOrigins }) {
  const to = (path) => redirectUrl(origin, path, allowedOrigins);

  return {
    async signUp({ email, password, displayName }) {
      if (!EMAIL.test(email ?? '')) return { ok: false, field: 'email', message: COPY.email_address_invalid };
      if ((password ?? '').length < MIN_PASSWORD) return { ok: false, field: 'password', message: COPY.weak_password };
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        // display_name only: the profiles trigger never reads a role from metadata (user-editable).
        options: { data: { display_name: (displayName ?? '').trim().slice(0, 80) }, emailRedirectTo: to('/auth/confirm') },
      });
      if (error) return { ok: false, message: friendlyError(error) };
      // With "Confirm email" on, there is no session until the link is used.
      return { ok: true, needsEmailConfirmation: !data?.session };
    },

    async signIn({ email, password }) {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      return error ? { ok: false, message: friendlyError(error) } : { ok: true };
    },

    // Redirects the page to Google. `next` is where to land after /auth/callback.
    async signInWithGoogle(next = '/') {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: to(`/auth/callback?next=${encodeURIComponent(safeNext(next))}`) },
      });
      return error ? { ok: false, message: friendlyError(error) } : { ok: true };
    },

    // Same answer whether or not the account exists (no user enumeration).
    async sendPasswordReset(email) {
      if (!EMAIL.test(email ?? '')) return { ok: false, field: 'email', message: COPY.email_address_invalid };
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: to('/auth/update-password') });
      if (error && /rate_limit/.test(error.code ?? '')) return { ok: false, message: friendlyError(error) };
      return { ok: true, message: 'If an account uses that email, we’ve sent a link to reset your password.' };
    },

    async updatePassword(newPassword) {
      if ((newPassword ?? '').length < MIN_PASSWORD) return { ok: false, field: 'password', message: COPY.weak_password };
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      return error ? { ok: false, message: friendlyError(error) } : { ok: true };
    },

    // This device only. The supabase-js default scope is 'global' (every device).
    async signOut() {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      return { ok: true, warning: error ? 'Signed out on this device.' : null };
    },

    // /auth/confirm?token_hash=…&type=email|recovery — from the custom email templates. Works on ANY
    // device (no PKCE verifier needed). Call it from a button click, not on page load: mail scanners
    // that open links would otherwise use up the one-time token.
    async confirmFromEmailLink(href) {
      const url = new URL(href);
      const err = readAuthError(url);
      if (err) return { ok: false, message: friendlyError({ code: err }) };
      const token_hash = url.searchParams.get('token_hash');
      const type = url.searchParams.get('type');
      if (!token_hash || !['email', 'recovery'].includes(type)) return { ok: false, message: COPY.otp_expired };
      const { error } = await supabase.auth.verifyOtp({ token_hash, type });
      if (error) return { ok: false, message: friendlyError(error) };
      return { ok: true, next: type === 'recovery' ? '/auth/update-password' : safeNext(url.searchParams.get('next') ?? '/') };
    },

    // Header for Circlo's Netlify Functions. The function verifies it with getClaims and reads the
    // role from the database; nothing the browser says about the role is trusted.
    async authHeader() {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      return token ? { Authorization: `Bearer ${token}` } : {};
    },

    // UI only: decides whether to SHOW the Agents link. The server and RLS enforce the real rule.
    async loadMyProfile() {
      const { data, error } = await supabase.from('profiles').select('id, display_name, role, business_id').single();
      return error ? null : data;
    },
  };
}

// Supabase returns auth errors as error_code / error_description in the query or the #fragment.
export function readAuthError(url) {
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
  return url.searchParams.get('error_code') ?? hash.get('error_code') ?? null;
}

export const canOpenAgents = (profile) => profile?.role === 'super_admin';
