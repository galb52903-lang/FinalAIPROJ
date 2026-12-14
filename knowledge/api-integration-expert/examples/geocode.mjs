// Worked example: geocode a city or US ZIP with the Open-Meteo Geocoding API (no key).
// Run: node knowledge/api-integration-expert/examples/geocode.mjs 33139
// Terms: free API is non-commercial only (<10,000 calls/day, 5,000/hour, 600/minute), CC BY 4.0.
// In Circlo this runs in a Netlify Function and the result is cached in `geocode_cache`.

export async function geocode(query, { fetchImpl = fetch, timeoutMs = 10_000 } = {}) {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.search = new URLSearchParams({ name: query.trim(), count: '1', countryCode: 'US', language: 'en', format: 'json' });
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`geocoding failed: HTTP ${res.status}`);
  const body = await res.json();
  const hit = body.results?.[0];
  if (!hit) return null; // no match: ask the user for a different city or ZIP
  return {
    query: query.trim().toLowerCase(),
    label: [hit.name, hit.admin1].filter(Boolean).join(', '),
    county: hit.admin2 ?? null,
    lat: hit.latitude,
    lon: hit.longitude,
    timezone: hit.timezone,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const q of process.argv.slice(2).length ? process.argv.slice(2) : ['33139', 'Fort Lauderdale', 'zzzz-no-such-place']) {
    console.log(q, '=>', JSON.stringify(await geocode(q)));
  }
}
