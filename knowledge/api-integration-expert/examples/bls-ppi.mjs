// Worked example: fetch Producer Price Index series from the BLS Public Data API.
// Run: node knowledge/api-integration-expert/examples/bls-ppi.mjs
// v1 needs no key (25 queries/day, 25 series/query, 10 years). With BLS_API_KEY it uses v2
// (500 queries/day, 50 series/query, 20 years). Both: 50 requests per 10 seconds.
// Gotcha: status can be REQUEST_SUCCEEDED while `message` says a series does not exist.

export async function fetchPpi(seriesIds, { startYear, endYear, key = process.env.BLS_API_KEY, fetchImpl = fetch } = {}) {
  const version = key ? 'v2' : 'v1';
  const body = { seriesid: seriesIds, startyear: String(startYear), endyear: String(endYear) };
  if (key) body.registrationkey = key;
  const res = await fetchImpl(`https://api.bls.gov/publicAPI/${version}/timeseries/data/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }, // without it BLS returns 415
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 429) throw new Error('BLS rate limit: serve cached price_index instead');
  const json = await res.json();
  if (json.status !== 'REQUEST_SUCCEEDED') throw new Error(`BLS error: ${json.message?.join('; ')}`);
  const warnings = json.message ?? [];
  const series = json.Results.series.map((s) => {
    const latest = s.data[0];
    const yearAgo = latest && s.data.find((d) => d.period === latest.period && Number(d.year) === Number(latest.year) - 1);
    return {
      series_id: s.seriesID,
      latest: latest ? { period: `${latest.year}-${latest.period}`, value: Number(latest.value), preliminary: latest.footnotes.some((f) => f.code === 'P') } : null,
      change_12m_pct: latest && yearAgo ? Number((((latest.value - yearAgo.value) / yearAgo.value) * 100).toFixed(1)) : null,
    };
  });
  return { version, warnings, series };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const year = new Date().getUTCFullYear();
  const out = await fetchPpi(['WPU1012', 'WPU081', 'WPU0912', 'WPU0661'], { startYear: year - 1, endYear: year });
  console.log(JSON.stringify(out, null, 2));
}
