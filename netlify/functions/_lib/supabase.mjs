// Supabase for Netlify Functions (Kit). One client PER REQUEST, built with the PUBLISHABLE key and the
// caller's own access token, so every query and RPC runs as that user under RLS (decision 0010).
// No Supabase secret key exists anywhere in Circlo: supabaseEnv() throws if one is configured.
// Worked example and sources: knowledge/supabase-auth-engineer/examples/function-deps.mjs.

export function supabaseEnv(env = process.env) {
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) throw new Error('SUPABASE_URL is missing or not a supabase.co project URL');
  if (!key || !key.startsWith('sb_publishable_')) throw new Error('SUPABASE_PUBLISHABLE_KEY must be the publishable key (sb_publishable_…)');
  for (const name of Object.keys(env)) {
    if (/SUPABASE_(SECRET|SERVICE_ROLE)/i.test(name)) throw new Error(`${name} must not exist (decision 0010)`);
  }
  return { url, key };
}

// A failed counter must fail closed, but keep the Postgres code so the guard can map it (pgError).
const counterError = (error) => Object.assign(new Error('usage counter unavailable'), { code: error?.code });

/** The guard's dependencies for one request. `createClient` is injected so tests need no supabase-js. */
export function makeDeps(createClient, env, token) {
  const { url, key } = supabaseEnv(env);
  const supabase = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return {
    supabase,
    // Verifies the JWT signature against the project's JWKS (asymmetric signing keys); without them
    // supabase-js falls back to asking the Auth server. Anonymous users are refused: Circlo has none.
    verifyToken: async (t) => {
      const { data, error } = await supabase.auth.getClaims(t);
      if (error || !data?.claims?.sub) return null;
      if (data.claims.is_anonymous === true) return null;
      return data.claims;
    },
    // { role, business_id } from the DATABASE. RLS lets a user read only their own row, which also proves
    // the token belongs to them. Throws on a database error (the guard answers 503, not 403).
    loadProfile: async (userId) => {
      const { data, error } = await supabase.from('profiles').select('role, business_id').eq('id', userId).maybeSingle();
      if (error) throw error;
      return data ?? null;
    },
    loadVerification: async (userId) => {
      const { data, error } = await supabase.from('profiles').select('businesses(verification)').eq('id', userId).maybeSingle();
      if (error) throw error;
      return data?.businesses?.verification ?? 'none';
    },
    // bump_ai_usage(kind) runs with the user's JWT and counts for auth.uid() (decision 0010).
    bumpUsage: async (_userId, kind) => {
      const { data, error } = await supabase.rpc('bump_ai_usage', { p_kind: kind });
      if (error) throw counterError(error);
      return Number(data);
    },
  };
}

/** Production wiring: supabase-js is imported on first use, so importing this file needs no package. */
export async function realDeps(token, env = process.env) {
  const { createClient } = await import('@supabase/supabase-js');
  return makeDeps(createClient, env, token);
}
