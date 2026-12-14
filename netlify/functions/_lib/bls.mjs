// BLS Public Data API client for refresh-prices (Remy).
// Sources (retrieved 2026-12-14): https://www.bls.gov/developers/ and knowledge/api-integration-expert/docs/bls-ppi.md.
// v1 needs no key: 25 queries a day, 25 series a query, 10 years. v2 (BLS_API_KEY set): 500 a day, 50 series, 20 years.
// Both: 50 requests per 10 seconds. The API can return REQUEST_SUCCEEDED with a "Series does not exist" message,
// so every answer is checked for messages and empty data.
// The key is never put in an error message or a log.

export const BLS_TIMEOUT_MS = 10_000;

export class BlsError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'BlsError';
    this.code = code; // 'upstream_error' | 'rate_limited'
  }
}

export function blsEndpoint(key) {
  return `https://api.bls.gov/publicAPI/${key ? 'v2' : 'v1'}/timeseries/data/`;
}

/**
 * Ask BLS for monthly values of the given series.
 * Returns:
 *   rows:        [{ series_id, period: 'YYYY-MM', value }] for M01 to M12 only (annual M13 is dropped)
 *   seriesCount: series that returned at least one value
 *   missing:     requested series with no usable value
 *   warnings:    BLS message strings, as returned
 *   version:     'v1' | 'v2'
 */
export async function fetchPriceSeries({ seriesIds, startYear, endYear, key, fetchImpl = fetch, timeoutMs = BLS_TIMEOUT_MS }) {
  const body = { seriesid: seriesIds, startyear: String(startYear), endyear: String(endYear) };
  if (key) body.registrationkey = key;

  let res;
  try {
    res = await fetchImpl(blsEndpoint(key), {
      method: 'POST',
      headers: { 'content-type': 'application/json' }, // BLS answers 415 without it
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new BlsError('upstream_error', 'BLS did not answer in time.');
  }
  if (res.status === 429) throw new BlsError('rate_limited', 'BLS is rate limiting requests. Prices stay as of the last refresh.');
  if (!res.ok) throw new BlsError('upstream_error', `BLS returned HTTP ${res.status}.`);

  let json;
  try {
    json = await res.json();
  } catch {
    throw new BlsError('upstream_error', 'BLS returned an unreadable answer.');
  }
  const warnings = Array.isArray(json?.message) ? json.message.map(String) : [];
  if (json?.status !== 'REQUEST_SUCCEEDED') {
    const quota = warnings.some((m) => /daily threshold/i.test(m));
    throw quota
      ? new BlsError('rate_limited', 'The BLS daily request limit is used up. Prices stay as of the last refresh.')
      : new BlsError('upstream_error', 'BLS did not accept the request.');
  }

  const byKey = new Map();
  for (const s of json.Results?.series ?? []) {
    for (const d of s.data ?? []) {
      if (!/^M(0[1-9]|1[0-2])$/.test(d.period)) continue; // M13 is the annual average
      const value = Number(d.value);
      if (!Number.isFinite(value) || value <= 0) continue;
      const row = { series_id: s.seriesID, period: `${d.year}-${d.period.slice(1)}`, value };
      byKey.set(`${row.series_id}|${row.period}`, row);
    }
  }
  const rows = [...byKey.values()];
  const found = new Set(rows.map((r) => r.series_id));
  return {
    rows,
    seriesCount: found.size,
    missing: seriesIds.filter((id) => !found.has(id)),
    warnings,
    version: key ? 'v2' : 'v1',
  };
}
