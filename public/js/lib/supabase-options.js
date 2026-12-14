// Pure parts of the browser Supabase client, kept apart from supabase.js so node --test can import them
// without /config.js (which scripts/build.mjs generates).

// PKCE: the browser gets a ?code= that supabase-js exchanges by itself (detectSessionInUrl). Tokens never
// appear in a URL. Email links use token_hash + verifyOtp instead (auth.js), so they work on any device.
export function browserClientOptions() {
  return { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true } };
}

// A secret key (sb_secret_…) or a legacy service_role JWT bypasses RLS and must never reach a page.
export function assertPublishableKey(key) {
  if (typeof key !== 'string' || !key.startsWith('sb_publishable_')) {
    throw new Error('Use the Supabase publishable key (sb_publishable_…) in the browser');
  }
  return key;
}

export function assertProjectUrl(url) {
  if (typeof url !== 'string' || !/^(https:\/\/[a-z0-9-]+\.supabase\.co|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/.test(url)) {
    throw new Error('SUPABASE_URL must be the project URL (https://<ref>.supabase.co)');
  }
  return url;
}

export function makeClient(create, { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY }) {
  return create(assertProjectUrl(SUPABASE_URL), assertPublishableKey(SUPABASE_PUBLISHABLE_KEY), browserClientOptions());
}
