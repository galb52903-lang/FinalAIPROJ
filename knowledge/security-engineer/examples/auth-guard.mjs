// Worked example: the guard at the top of every Circlo Netlify Function.
// Order: token present -> token verified (getClaims, JWKS) -> role from DATABASE -> role check
// -> kill switch -> daily limit. OWASP Authorization Cheat Sheet: deny by default, validate
// permissions on every request, least privilege.
//
// `deps` is injected so this runs in tests without Supabase:
//   verifyToken(token)       -> claims | null   (real: supabase.auth.getClaims(token))
//   loadRole(userId)         -> 'user' | 'super_admin' | null   (real: select role from profiles)
//   bumpUsage(userId, kind)  -> count after increment   (real: ai_usage upsert, done by the function)

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export function makeGuard(deps, env = process.env) {
  return async function guard(req, { role: requiredRole = 'user', usage = null, limit = Infinity, agent = false } = {}) {
    const header = req.headers.get('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return { error: json(401, { error: 'Sign in required' }) };

    const claims = await deps.verifyToken(token).catch(() => null);
    if (!claims?.sub) return { error: json(401, { error: 'Session expired, sign in again' }) };

    // Never trust a role sent by the client or stored in user-editable metadata.
    const role = await deps.loadRole(claims.sub);
    if (!role) return { error: json(403, { error: 'No profile' }) };
    if (requiredRole === 'super_admin' && role !== 'super_admin') return { error: json(403, { error: 'Not allowed' }) };

    if (agent && env.AGENTS_ENABLED === 'false') return { error: json(503, { error: 'Agents are switched off' }) };

    if (usage) {
      const count = await deps.bumpUsage(claims.sub, usage);
      if (count > limit) return { error: json(429, { error: `Daily limit reached (${limit}). Try again tomorrow.` }) };
    }
    return { user: { id: claims.sub, role } };
  };
}
