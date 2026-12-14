// Open-Meteo Geocoding client (Remy). Only the geocode function calls it, so results can be cached.
// Source: https://open-meteo.com/en/docs/geocoding-api (retrieved 2026-12-14, knowledge/api-integration-expert/docs/open-meteo-geocoding.md).
// Terms: the free API is non-commercial only (decision 0013). Data is CC BY 4.0: credit it on the Resources page.
// Limits: 10,000 a day, 5,000 an hour, 600 a minute. No key is used.

export const OPEN_METEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
export const OPEN_METEO_TIMEOUT_MS = 10_000;

export class OpenMeteoError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'OpenMeteoError';
    this.code = code; // 'upstream_error' | 'rate_limited'
  }
}

/** Cache key: lower case, trimmed, inner spaces collapsed. Matches geocode_cache.query (migration 20261214120400). */
export function normalizeQuery(raw) {
  return typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ').toLowerCase() : '';
}

/**
 * Look up one city or ZIP in the US.
 * Returns { lat, lon, label, county, timezone } or null when Open-Meteo has no match.
 * Throws OpenMeteoError for timeouts, HTTP errors and unreadable answers.
 */
export async function searchPlace(query, { fetchImpl = fetch, timeoutMs = OPEN_METEO_TIMEOUT_MS } = {}) {
  const url = new URL(OPEN_METEO_URL);
  url.search = new URLSearchParams({ name: query, count: '1', countryCode: 'US', language: 'en', format: 'json' }).toString();

  let res;
  try {
    res = await fetchImpl(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new OpenMeteoError('upstream_error', 'The place lookup did not answer in time.');
  }
  if (res.status === 429) throw new OpenMeteoError('rate_limited', 'The place lookup is busy. Try again in a minute.');
  if (!res.ok) throw new OpenMeteoError('upstream_error', `The place lookup returned HTTP ${res.status}.`);

  let body;
  try {
    body = await res.json();
  } catch {
    throw new OpenMeteoError('upstream_error', 'The place lookup returned an unreadable answer.');
  }
  // No match: the key `results` is absent (knowledge notes, 2026-12-14). Not an error.
  const hit = Array.isArray(body?.results) ? body.results[0] : undefined;
  if (!hit) return null;
  if (!Number.isFinite(hit.latitude) || !Number.isFinite(hit.longitude)) {
    throw new OpenMeteoError('upstream_error', 'The place lookup returned no coordinates.');
  }
  return {
    lat: hit.latitude,
    lon: hit.longitude,
    label: [hit.name, hit.admin1].filter(Boolean).join(', '),
    county: hit.admin2 ?? null,
    timezone: hit.timezone ?? null,
  };
}
