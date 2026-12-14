// Worked example: the real dependencies for the guard in
// knowledge/security-engineer/examples/auth-guard.mjs, built on supabase-js inside a Netlify Function.
// One Supabase client PER REQUEST, created with the PUBLISHABLE key and the caller's own access token,
// so every query and RPC runs as that user under RLS (decision 0010). No secret key exists.
//
// `createClient` is injected so tests run without @supabase/supabase-js or a network.
// Sources (2026-12-14): supabase.com/docs/reference/javascript/{initializing (global.headers),
//   auth-getclaims}, supabase.com/docs/guides/api/api-keys.

export function supabaseEnv(env) {
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) throw new Error('SUPABASE_URL is missing or not a supabase.co project URL');
  if (!key || !key.startsWith('sb_publishable_')) throw new Error('SUPABASE_PUBLISHABLE_KEY must be the publishable key');
  for (const name of Object.keys(env)) {
    if (/SUPABASE_(SECRET|SERVICE_ROLE)/.test(name)) throw new Error(`${name} must not exist (decision 0010)`);
  }
  return { url, key };
}

export function makeDeps(createClient, env, token) {
  const { url, key } = supabaseEnv(env);
  const supabase = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return {
    supabase,
    // Verifies the JWT signature against the project's JWKS (asymmetric signing keys must be on).
    verifyToken: async (t) => {
      const { data, error } = await supabase.auth.getClaims(t);
      if (error || !data?.claims?.sub) return null;
      if (data.claims.is_anonymous === true) return null;   // Circlo has no anonymous users
      return data.claims;
    },
    // RLS lets a user read only their own profile row, so this also proves the token belongs to them.
    loadRole: async (userId) => {
      const { data, error } = await supabase.from('profiles').select('role').eq('id', userId).single();
      return error ? null : data.role;
    },
    loadVerification: async (userId) => {
      const { data } = await supabase.from('profiles').select('businesses(verification)').eq('id', userId).single();
      return data?.businesses?.verification ?? 'none';
    },
    bumpUsage: async (_userId, kind) => {
      const { data, error } = await supabase.rpc('bump_ai_usage', { p_kind: kind });
      if (error) throw new Error('usage counter unavailable');
      return data;
    },
  };
}
