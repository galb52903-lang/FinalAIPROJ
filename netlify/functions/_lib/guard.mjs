// The guard at the top of every Circlo Netlify Function (Kit; skill function-auth-guard).
//   const g = await guard(req, { role: 'super_admin', usage: 'agent_chat', limit: 50, agent: true });
//   if (g.error) return g.error;            // a Response: { "error": code, "message": text }
//   g.user = { id, role, businessId }, g.supabase = the caller's own client (RLS applies), g.token
//
// Order: bearer token -> verified (getClaims, JWKS) -> role from the DATABASE -> role check -> business
// check -> agents kill switch -> daily limit. Deny by default. Nothing the browser says about a role is
// read: not a header, not the body, not user_metadata. Never returns tokens or stack traces.
// Adapted from knowledge/security-engineer/examples/auth-guard.mjs to the shared error format (http.mjs).
import { error, pgError } from './http.mjs';
import { realDeps } from './supabase.mjs';

// Daily limits (decisions 0006 and 0012). identify: 10, or 30 for a verified business.
export const identifyLimit = (verification) => (verification === 'verified' ? 30 : 10);
export const DAILY_LIMITS = Object.freeze({ identify: identifyLimit, agent_chat: 50, agent_propose: 10 });

const UNAUTHENTICATED = 'Sign in to continue.';
const EXPIRED = 'Your session has expired. Log in again.';

/**
 * deps is either an object with { verifyToken, loadProfile, loadVerification, bumpUsage, supabase? } (tests)
 * or a function (token) => deps for one request (production: realDeps).
 * Options: role ('user' | 'super_admin'), usage (kind for bump_ai_usage), limit (number or fn(verification)),
 * agent (honour AGENTS_ENABLED=false), business (the caller must have a business).
 */
export function makeGuard(deps, env = process.env) {
  return async function guard(req, { role: requiredRole = 'user', usage = null, limit = Infinity, agent = false, business = false } = {}) {
    const header = req.headers.get('authorization') ?? '';
    const token = /^Bearer\s+\S+$/i.test(header) ? header.split(/\s+/)[1] : null;
    if (!token) return { error: error(401, 'unauthenticated', UNAUTHENTICATED) };

    let d;
    try {
      d = typeof deps === 'function' ? await deps(token) : deps;
    } catch {
      // A missing or wrong Supabase setting is a server problem, not a bad token.
      return { error: error(503, 'unavailable', 'Sign-in is not available right now. Try again in a moment.') };
    }
    let claims = null;
    try {
      claims = await d.verifyToken(token);
    } catch {
      claims = null;
    }
    if (!claims?.sub) return { error: error(401, 'unauthenticated', EXPIRED) };

    // The role comes from the database on every request, so a demotion takes effect at once.
    let profile;
    try {
      profile = await d.loadProfile(claims.sub);
    } catch {
      return { error: error(503, 'unavailable', 'We can’t check your account right now. Try again in a moment.') };
    }
    if (!profile?.role) return { error: error(403, 'forbidden', 'This account has no profile yet.') };
    if (requiredRole === 'super_admin' && profile.role !== 'super_admin') return { error: error(403, 'forbidden', 'This is for Circlo admins.') };
    if (business && !profile.business_id) return { error: error(403, 'forbidden', 'Add your business first.') };

    if (agent && env.AGENTS_ENABLED === 'false') return { error: error(503, 'unavailable', 'Agents are switched off right now.') };

    if (usage) {
      try {
        // The limit may depend on the business's verification, read from the database.
        const max = typeof limit === 'function' ? limit(await d.loadVerification(claims.sub)) : limit;
        const count = await d.bumpUsage(claims.sub, usage);
        if (count > max) return { error: error(429, 'rate_limited', `You’ve reached today’s limit (${max}). Try again tomorrow.`) };
      } catch (err) {
        return { error: ['42501', '28000', '54000'].includes(err?.code) ? pgError(err) : error(503, 'unavailable', 'We can’t check your usage right now. Try again in a moment.') };
      }
    }
    return { user: { id: claims.sub, role: profile.role, businessId: profile.business_id ?? null }, supabase: d.supabase, token };
  };
}

// Production guard: a fresh Supabase client per request, with the caller's JWT.
export const guard = makeGuard((token) => realDeps(token));
