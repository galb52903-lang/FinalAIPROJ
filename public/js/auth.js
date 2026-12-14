// Circlo's browser auth layer on supabase-js: email + password, Continue with Google, forgot password,
// sign out, the profile (role) and tokens for the Netlify Functions.
// Worked example and sources: knowledge/supabase-auth-engineer/examples/auth-client.mjs.
//
// Every call returns { ok, field?, code?, message? } and never shows raw server text. The role is read from
// the `profiles` table only, never from user_metadata (user-editable). The role here decides what the UI
// SHOWS; the database (RLS) and the function guard enforce access.

// ---------- pure helpers ----------
export const MIN_PASSWORD = 10;
const MAX_PASSWORD = 72; // bcrypt limit; UNVERIFIED that Supabase rejects longer ones, the client check is harmless
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// Same-site paths only; never "//evil.example" or "/\evil" (open redirect). /auth/* would loop back here.
export function safeNext(next) {
  if (typeof next !== 'string' || !/^\/(?![/\\])[\w\-./?=&%]*$/.test(next)) return '/';
  // "//" or a "." / ".." segment can resolve to //host (for example /.//evil.example), and pushState throws.
  if (/\/\/|(^|\/)\.\.?(\/|$|[?#])/.test(next)) return '/';
  return next.startsWith('/auth/') ? '/' : next;
}

export function redirectUrl(origin, path, allowedOrigins) {
  if (!allowedOrigins.includes(origin)) throw new Error(`Origin not allowed for auth redirects: ${origin}`);
  return new URL(path, origin).toString();
}

export const isValidEmail = (email) => EMAIL.test((email ?? '').trim());

// Decision 0014: at least 10 characters with letters and digits (also set in Supabase Authentication > Providers > Email).
export function validatePassword(password) {
  const pw = password ?? '';
  if (pw.length < MIN_PASSWORD || !/\p{L}/u.test(pw) || !/\d/.test(pw)) return COPY.weak_password;
  if (pw.length > MAX_PASSWORD) return COPY.password_too_long;
  return null;
}

export const OFFLINE_MESSAGE = 'You’re offline. Connect to sign in.';

// Codes from supabase.com/docs/guides/auth/debugging/error-codes. Copy follows docs/auth-screens-spec.md.
export const COPY = {
  invalid_credentials: 'That email and password don’t match. Try again, or reset your password.',
  email_not_confirmed: 'Confirm your email first. Check your inbox for the link we sent.',
  user_already_exists: 'If that email is new, check your inbox for a confirmation link. If you already have an account, log in.',
  email_exists: 'If that email is new, check your inbox for a confirmation link. If you already have an account, log in.',
  weak_password: 'Choose a longer password: at least 10 characters, with letters and numbers.',
  password_too_long: 'Use 72 characters or fewer for your password.',
  same_password: 'Choose a password you haven’t used here before.',
  over_email_send_rate_limit: 'We’ve sent too many emails just now. Wait a few minutes and try again.',
  over_request_rate_limit: 'Too many attempts. Wait a few minutes and try again.',
  signup_disabled: 'New sign-ups are paused right now.',
  email_address_invalid: 'Enter a valid email address.',
  email_address_not_authorized: 'We can’t send email to that address yet. Contact Circlo support.',
  provider_disabled: 'Google sign-in isn’t available right now. Use email and password.',
  oauth_provider_not_supported: 'Google sign-in isn’t available right now. Use email and password.',
  access_denied: 'Google sign-in was cancelled. You can try again, or use email and password.',
  otp_expired: 'That link has expired or was already used. Request a new one.',
  flow_state_expired: 'Sign-in took too long. Start again.',
  flow_state_not_found: 'Finish signing in on the same browser where you started.',
  bad_code_verifier: 'Finish signing in on the same browser where you started.',
  session_not_found: 'You’ve been signed out. Log in again.',
  reauthentication_needed: 'For your security, log in again before changing your password.',
  validation_failed: 'Check the highlighted fields and try again.',
  offline: OFFLINE_MESSAGE,
  generic: 'Something went wrong. Check your connection and try again.',
};

// Network failures from supabase-js: AuthRetryableFetchError (status 0 or 5xx without a body).
const isNetworkError = (e) => e?.name === 'AuthRetryableFetchError' || e?.status === 0;

export function errorCode(error) {
  if (!error) return null;
  if (isNetworkError(error)) return 'offline';
  return error.code && COPY[error.code] ? error.code : 'generic';
}
export function friendlyError(error) {
  return error ? COPY[errorCode(error)] : null;
}

// Supabase reports a failed redirect as error_code / error in the query string or the #fragment.
export function readAuthError(url) {
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
  const code = url.searchParams.get('error_code') ?? hash.get('error_code');
  if (code) return code;
  return url.searchParams.get('error') ?? hash.get('error') ?? null;
}

export const isSuperAdmin = (profile) => profile?.role === 'super_admin';

const NEXT_KEY = 'circlo.auth.next';

function defaultStorage() {
  try { return globalThis.sessionStorage ?? null; } catch { return null; }
}

// ---------- the service ----------
// `getSupabase` returns (a promise of) the client. Everything else is injectable so node --test needs
// no browser, network or keys (tests/unit/auth.test.mjs).
export function makeAuthService(getSupabase, {
  origin = globalThis.location?.origin,
  allowedOrigins = origin ? [origin] : [],
  isOnline = () => globalThis.navigator?.onLine !== false,
  storage = defaultStorage(),
  now = () => Math.floor(Date.now() / 1000),
} = {}) {
  const to = (path) => redirectUrl(origin, path, allowedOrigins);
  let profileCache = null; // { userId, profile }

  const fail = (error, extra = {}) => ({ ok: false, code: errorCode(error), message: friendlyError(error), ...extra });
  const offline = () => ({ ok: false, code: 'offline', message: OFFLINE_MESSAGE });
  // A thrown fetch failure (offline mid-request) must not escape the screens.
  const guarded = (fn) => async (...args) => {
    if (!isOnline()) return offline();
    try { return await fn(...args); } catch (err) { return fail(err); }
  };

  const api = {
    signUp: guarded(async ({ email, password, displayName }) => {
      const mail = (email ?? '').trim();
      if (!isValidEmail(mail)) return { ok: false, field: 'email', code: 'email_address_invalid', message: COPY.email_address_invalid };
      const weak = validatePassword(password);
      if (weak) return { ok: false, field: 'password', code: 'weak_password', message: weak };
      const supabase = await getSupabase();
      const { data, error } = await supabase.auth.signUp({
        email: mail,
        password,
        // display_name only: the profiles trigger never reads a role from metadata (user-editable).
        options: { data: { display_name: (displayName ?? '').trim().slice(0, 80) }, emailRedirectTo: to('/auth/confirm') },
      });
      // Never reveal that an account exists: "already registered" looks like success (screen 3).
      if (error && !['user_already_exists', 'email_exists'].includes(error.code)) return fail(error, error.code === 'weak_password' ? { field: 'password' } : {});
      // With "Confirm email" on there is no session until the link is used.
      return { ok: true, needsEmailConfirmation: !data?.session, email: mail };
    }),

    signIn: guarded(async ({ email, password }) => {
      const mail = (email ?? '').trim();
      if (!isValidEmail(mail)) return { ok: false, field: 'email', code: 'email_address_invalid', message: COPY.email_address_invalid };
      if (!password) return { ok: false, field: 'password', code: 'validation_failed', message: 'Enter your password.' };
      const supabase = await getSupabase();
      const { error } = await supabase.auth.signInWithPassword({ email: mail, password });
      return error ? fail(error) : { ok: true };
    }),

    // Redirects the page to Google. The redirect URL has no query string, so it matches Supabase's Redirect
    // URLs list exactly (whether Supabase matches a query is unverified). `next` waits in sessionStorage.
    signInWithGoogle: guarded(async (next = '/') => {
      const supabase = await getSupabase();
      storage?.setItem(NEXT_KEY, safeNext(next));
      const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: to('/auth/callback') } });
      if (error) { storage?.removeItem(NEXT_KEY); return fail(error); }
      return { ok: true };
    }),

    // Reads and clears the path saved by signInWithGoogle. Always safe to navigate to.
    takeNext(fallback = '/') {
      const saved = storage?.getItem(NEXT_KEY);
      storage?.removeItem(NEXT_KEY);
      return safeNext(saved ?? fallback);
    },

    // Same answer whether or not the account exists (no user enumeration).
    sendPasswordReset: guarded(async (email) => {
      const mail = (email ?? '').trim();
      if (!isValidEmail(mail)) return { ok: false, field: 'email', code: 'email_address_invalid', message: COPY.email_address_invalid };
      const supabase = await getSupabase();
      const { error } = await supabase.auth.resetPasswordForEmail(mail, { redirectTo: to('/auth/update-password') });
      if (error && /rate_limit/.test(error.code ?? '')) return fail(error);
      return { ok: true, email: mail, message: 'If an account uses that email, we’ve sent a link to reset your password.' };
    }),

    // "Send again" on the check-your-inbox screen. Same answer for any address.
    resendConfirmation: guarded(async (email) => {
      const mail = (email ?? '').trim();
      if (!isValidEmail(mail)) return { ok: false, field: 'email', code: 'email_address_invalid', message: COPY.email_address_invalid };
      const supabase = await getSupabase();
      const { error } = await supabase.auth.resend({ type: 'signup', email: mail, options: { emailRedirectTo: to('/auth/confirm') } });
      if (error && /rate_limit/.test(error.code ?? '')) return fail(error);
      return { ok: true, email: mail };
    }),

    updatePassword: guarded(async (newPassword) => {
      const weak = validatePassword(newPassword);
      if (weak) return { ok: false, field: 'password', code: 'weak_password', message: weak };
      const supabase = await getSupabase();
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      return error ? fail(error, ['weak_password', 'same_password'].includes(error.code) ? { field: 'password' } : {}) : { ok: true };
    }),

    // This device only. The supabase-js default scope is 'global' (every device).
    async signOut() {
      profileCache = null;
      try {
        const supabase = await getSupabase();
        const { error } = await supabase.auth.signOut({ scope: 'local' });
        return { ok: true, warning: error ? 'Signed out on this device.' : null };
      } catch {
        return { ok: true, warning: 'Signed out on this device.' };
      }
    },

    // /auth/confirm?token_hash=…&type=email|recovery from the custom email templates. Works on ANY device
    // (no PKCE verifier). Call it from a button tap, never on page load: mail scanners that open links
    // would use up the one-time token.
    confirmFromEmailLink: guarded(async (href) => {
      let url;
      try { url = new URL(href); } catch { return { ok: false, code: 'otp_expired', message: COPY.otp_expired }; }
      const errCode = readAuthError(url);
      if (errCode) return { ok: false, code: errCode in COPY ? errCode : 'otp_expired', message: COPY[errCode] ?? COPY.otp_expired };
      const token_hash = url.searchParams.get('token_hash');
      const type = url.searchParams.get('type');
      if (!token_hash || !['email', 'recovery'].includes(type)) return { ok: false, code: 'otp_expired', message: COPY.otp_expired };
      const supabase = await getSupabase();
      const { error } = await supabase.auth.verifyOtp({ token_hash, type });
      if (error) return fail(error);
      return { ok: true, type, next: type === 'recovery' ? '/auth/update-password' : safeNext(url.searchParams.get('next') ?? '/') };
    }),

    // Local storage only (not authenticated). Fine for the UI; servers never trust it.
    async getSession() {
      const supabase = await getSupabase();
      const { data } = await supabase.auth.getSession();
      return data?.session ?? null;
    },

    // { id, display_name, role, business_id } or null. The role comes from the database. If the network
    // fails, the last known profile for the same user is returned.
    async getProfile({ refresh = false } = {}) {
      const session = await api.getSession();
      if (!session?.user?.id) { profileCache = null; return null; }
      const userId = session.user.id;
      if (!refresh && profileCache?.userId === userId) return profileCache.profile;
      try {
        const supabase = await getSupabase();
        const { data, error } = await supabase.from('profiles').select('id, display_name, role, business_id').eq('id', userId).maybeSingle();
        if (error) throw error;
        if (!data) return null;
        profileCache = { userId, profile: data };
        return data;
      } catch {
        return profileCache?.userId === userId ? profileCache.profile : null;
      }
    },

    // cb(session, event): session first, as app.js and router.js expect. Returns an unsubscribe function straight
    // away, even though the client loads async.
    // supabase-js warns against calling its own methods inside the callback, so cb runs in a later task.
    onAuthChange(cb) {
      let unsubscribe = null;
      let cancelled = false;
      Promise.resolve(getSupabase()).then((supabase) => {
        if (cancelled) return;
        const { data } = supabase.auth.onAuthStateChange((event, session) => {
          if (event === 'SIGNED_OUT') profileCache = null;
          setTimeout(() => cb(session, event), 0);
        });
        unsubscribe = () => data.subscription.unsubscribe();
      }).catch(() => {});
      return () => { cancelled = true; unsubscribe?.(); };
    },

    // The access token for a Netlify Function, refreshed first if it would expire within minTtlSeconds
    // (agent-propose runs up to 15 minutes, so it asks for 1200). null when signed out or the refresh fails.
    async accessToken({ minTtlSeconds = 60 } = {}) {
      try {
        const supabase = await getSupabase();
        const { data } = await supabase.auth.getSession();
        let session = data?.session;
        if (!session) return null;
        if ((session.expires_at ?? 0) - now() < minTtlSeconds) {
          if (!isOnline()) return session.expires_at > now() ? session.access_token : null;
          const refreshed = await supabase.auth.refreshSession();
          session = refreshed.data?.session ?? null;
        }
        return session?.access_token ?? null;
      } catch {
        return null;
      }
    },

    isSuperAdmin,
  };
  return api;
}

// ---------- the app's instance ----------
let instance = null;
// supabase.js reads /config.js, so it is imported on first use (keeps this module importable in tests).
const svc = () => (instance ??= makeAuthService(async () => (await import('./supabase.js')).getClient()));

export const signUp = (a) => svc().signUp(a);
export const signIn = (a) => svc().signIn(a);
export const signInWithGoogle = (next) => svc().signInWithGoogle(next);
export const takeNext = (fallback) => svc().takeNext(fallback);
export const sendPasswordReset = (email) => svc().sendPasswordReset(email);
export const resendConfirmation = (email) => svc().resendConfirmation(email);
export const updatePassword = (pw) => svc().updatePassword(pw);
export const signOut = () => svc().signOut();
export const confirmFromEmailLink = (href) => svc().confirmFromEmailLink(href);
export const getSession = () => svc().getSession();
export const getProfile = (opts) => svc().getProfile(opts);
export const onAuthChange = (cb) => svc().onAuthChange(cb);
export const accessToken = (opts) => svc().accessToken(opts);
