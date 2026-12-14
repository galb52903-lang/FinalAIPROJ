// Worked example: a scheduled Netlify Function (modern syntax) that refreshes BLS price indexes daily.
// Limits: scheduled functions run up to 30 s, in UTC, and receive no request payload.
// Secrets: SUPABASE_URL + a write path the function is allowed to use; BLS_API_KEY is optional.
// In Circlo the BLS call lives in a shared helper (see api-integration-expert/examples/bls-ppi.mjs).

export default async function refreshPrices(req) {
  const { next_run } = await req.json().catch(() => ({})); // Netlify sends { next_run } for scheduled runs
  const series = JSON.parse(process.env.CIRCLO_BLS_SERIES ?? '["WPU1012","WPU081","WPU0912"]');
  const year = new Date().getUTCFullYear();
  const res = await fetch(`https://api.bls.gov/publicAPI/${process.env.BLS_API_KEY ? 'v2' : 'v1'}/timeseries/data/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seriesid: series, startyear: String(year - 1), endyear: String(year), ...(process.env.BLS_API_KEY ? { registrationkey: process.env.BLS_API_KEY } : {}) }),
    signal: AbortSignal.timeout(10_000), // stay far below the 30 s limit
  });
  const body = await res.json();
  // ...upsert body.Results.series into price_index here...
  console.log(`refreshed ${body.Results?.series?.length ?? 0} series; next run ${next_run ?? 'unknown'}`);
  return new Response(null, { status: 204 });
}

export const config = { schedule: '@daily' };
