// POST /api/geocode (Remy, docs/architecture-plan.md section 5).
// Body: { query: "33127" | "Miami" } (2 to 100 characters).
// Order: cache (geocode_cache, read with the caller's JWT) -> Open-Meteo -> cache_geocode RPC (insert-only).
// Only signed-in permanent users may call it (the guard, and the RPC's is_permanent_user check).
import { json, error, readJson, requireMethod, pgError } from './_lib/http.mjs';
import { searchPlace, normalizeQuery, OpenMeteoError } from './_lib/open-meteo.mjs';

export const GEOCODE_DAILY_LIMIT = 30;

const nextUtcMidnight = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();

export function makeGeocode({ guard, fetchImpl = fetch, timeoutMs, now = () => new Date() }) {
  return async function geocode(req) {
    const notAllowed = requireMethod(req, 'POST');
    if (notAllowed) return notAllowed;

    const g = await guard(req, { role: 'user' }); // no usage option: only a cache miss counts (see below)
    if (g.error) return g.error;

    const parsed = await readJson(req);
    if (parsed.error) return parsed.error;
    const query = normalizeQuery(parsed.body.query);
    if (query.length < 2 || query.length > 100) {
      return error(400, 'bad_request', 'Enter a city or a ZIP code of 2 to 100 characters.');
    }

    // 1. Cache. geocode_cache is readable by anyone (RLS), so the caller's client can read it.
    const cached = await g.supabase.from('geocode_cache').select('lat, lon, label').eq('query', query).maybeSingle();
    if (cached.error) return pgError(cached.error);
    if (cached.data) {
      return json(200, { query, lat: cached.data.lat, lon: cached.data.lon, label: cached.data.label, cached: true });
    }

    // 2. Daily limit, counted only on a cache miss (cache hits are free). 30 a day per user.
    const bumped = await g.supabase.rpc('bump_ai_usage', { p_kind: 'geocode' });
    if (bumped.error) {
      return bumped.error.code === '54000' || bumped.error.code === '42501' || bumped.error.code === '28000'
        ? pgError(bumped.error)
        : error(503, 'unavailable', 'We can’t check your usage right now. Try again in a moment.');
    }
    if (Number(bumped.data) > GEOCODE_DAILY_LIMIT) {
      return json(
        429,
        {
          error: 'rate_limited',
          message: `You’ve reached today’s limit of ${GEOCODE_DAILY_LIMIT} new place lookups. Cached places still work.`,
          resets_at: nextUtcMidnight(now()),
        },
      );
    }

    // 3. Open-Meteo, server side only (its terms need the call to come from our code).
    let place;
    try {
      place = await searchPlace(query, { fetchImpl, ...(timeoutMs ? { timeoutMs } : {}) });
    } catch (err) {
      if (err instanceof OpenMeteoError && err.code === 'rate_limited') {
        return error(429, 'rate_limited', err.message);
      }
      return error(502, 'upstream_error', 'The place lookup is not available right now. Try again later.');
    }
    if (!place) return error(404, 'not_found', "We couldn't find that city or ZIP code. Try another.");

    // 4. Cache it. A failed write does not fail the search. 22023 geocode_out_of_bounds means the place
    // is outside the allowed area: do not cache it, but still return it.
    const written = await g.supabase.rpc('cache_geocode', {
      p_query: query,
      p_lat: place.lat,
      p_lon: place.lon,
      p_label: place.label,
    });
    if (written.error || !written.data) {
      return json(200, { query, lat: place.lat, lon: place.lon, label: place.label, cached: false });
    }
    // The RPC returns the row that is stored (an existing row wins; the cache is insert-only).
    return json(200, {
      query,
      lat: written.data.lat,
      lon: written.data.lon,
      label: written.data.label,
      cached: false,
    });
  };
}

// Production wiring. The guard is loaded on the first request, so tests can import makeGeocode alone.
let handler;
export default async function (req) {
  if (!handler) {
    const { guard } = await import('./_lib/guard.mjs');
    handler = makeGeocode({ guard });
  }
  return handler(req);
}
