// Place lookup for the browser (Remy, docs/architecture-plan.md section 4).
// 1. geocode_cache, read directly (RLS lets anyone read it).
// 2. /api/geocode, only for a signed-in user (anonymous users cannot call it).
// Attribution for the coordinates: "Location data by Open-Meteo.com (CC BY 4.0)" (Wren puts it on Resources).
// Supabase, auth and api modules are loaded on first use, so this file has no import-time side effects.

const normalize = (raw) => (typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ').toLowerCase() : '');

async function defaultReadCache(key) {
  try {
    const { getClient } = await import('../supabase.js');
    const { data, error } = await getClient()
      .from('geocode_cache')
      .select('lat, lon, label')
      .eq('query', key)
      .maybeSingle();
    return error ? null : data ?? null;
  } catch {
    return null; // a cache read failure must not block the search
  }
}

async function defaultIsSignedIn() {
  const { getSession } = await import('../auth.js');
  return Boolean(await getSession());
}

async function defaultCallGeocode(key) {
  const { apiFetch } = await import('../api.js');
  return apiFetch('/api/geocode', { body: { query: key } });
}

/**
 * resolvePlace(query) -> { lat, lon, label } | null (no match).
 * Throws Error('sign_in_required') when the place is not cached and the user is not signed in.
 * `deps` replaces the three steps in tests: readCache(key), isSignedIn(), callGeocode(key).
 */
export async function resolvePlace(query, deps = {}) {
  const key = normalize(query);
  if (key.length < 2 || key.length > 100) return null;

  const hit = await (deps.readCache ?? defaultReadCache)(key);
  if (hit) return { lat: hit.lat, lon: hit.lon, label: hit.label ?? key };

  const signedIn = await (deps.isSignedIn ?? defaultIsSignedIn)();
  if (!signedIn) throw new Error('sign_in_required');

  try {
    const found = await (deps.callGeocode ?? defaultCallGeocode)(key);
    return { lat: found.lat, lon: found.lon, label: found.label };
  } catch (err) {
    if (err && err.status === 404) return null; // "couldn't find that city or ZIP"
    throw err;
  }
}

/**
 * currentPosition() -> { lat, lon } | null.
 * Returns null when the browser has no geolocation, the user says no, or 10 seconds pass.
 * `options.geolocation` replaces navigator.geolocation in tests.
 */
export function currentPosition({ geolocation = globalThis.navigator?.geolocation, timeoutMs = 10_000 } = {}) {
  if (!geolocation || typeof geolocation.getCurrentPosition !== 'function') return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(timer);
        resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude });
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 300_000 },
    );
  });
}
