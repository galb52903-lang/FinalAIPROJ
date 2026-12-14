// POST /api/refresh-prices (Remy, decision 0014 section 8, docs/architecture-plan.md section 5).
// Super admin only, from the Agents page, with the admin's own JWT. There is NO schedule.
// Writes the monthly PPI values through upsert_price_index (the RPC checks is_super_admin()).
// The series list comes from data/bls-series.json. BLS v1 by default; v2 when BLS_API_KEY is set (decision 0009).
import { json, error, requireMethod, pgError } from './_lib/http.mjs';
import { fetchPriceSeries, BlsError } from './_lib/bls.mjs';
import priceSeries from '../../data/bls-series.json' with { type: 'json' };

export const COOLDOWN_MS = 12 * 60 * 60 * 1000; // BLS v1 allows 25 queries a day; one refresh per 12 h at most
const RPC_CHUNK = 500; // upsert_price_index accepts at most 500 rows per call

export function makeRefreshPrices({
  guard,
  fetchImpl = fetch,
  env = process.env,
  now = () => new Date(),
  seriesIds = Object.keys(priceSeries.series),
}) {
  return async function refreshPrices(req) {
    const notAllowed = requireMethod(req, 'POST');
    if (notAllowed) return notAllowed;

    const g = await guard(req, { role: 'super_admin' });
    if (g.error) return g.error;

    // Cooldown: the newest fetched_at in price_index (readable by everyone, RLS).
    const latest = await g.supabase
      .from('price_index')
      .select('fetched_at')
      .order('fetched_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (latest.error) return pgError(latest.error);
    if (latest.data?.fetched_at) {
      const last = new Date(latest.data.fetched_at).getTime();
      const remainingMs = last + COOLDOWN_MS - now().getTime();
      if (remainingMs > 0) {
        const retryAfterS = Math.ceil(remainingMs / 1000);
        return json(
          429,
          {
            error: 'cooldown',
            message: `Prices were refreshed at ${new Date(last).toISOString()}. You can refresh again 12 hours after that.`,
            retry_after_s: retryAfterS,
          },
          { 'retry-after': String(retryAfterS) },
        );
      }
    }

    const year = now().getUTCFullYear();
    let fetched;
    try {
      fetched = await fetchPriceSeries({
        seriesIds,
        startYear: year - 1, // 13 months back: the 12-month change needs a year-earlier value
        endYear: year,
        key: env.BLS_API_KEY || undefined,
        fetchImpl,
      });
    } catch (err) {
      if (err instanceof BlsError) {
        return error(err.code === 'rate_limited' ? 429 : 502, err.code, err.message);
      }
      return error(500, 'internal_error', 'Something went wrong. Please try again.');
    }
    if (fetched.rows.length === 0) {
      return error(502, 'upstream_error', 'BLS returned no values for the series. Prices were not changed.');
    }

    let upserted = 0;
    for (let i = 0; i < fetched.rows.length; i += RPC_CHUNK) {
      const chunk = fetched.rows.slice(i, i + RPC_CHUNK).map((r) => ({ series_id: r.series_id, period: r.period, value: r.value }));
      const written = await g.supabase.rpc('upsert_price_index', { p_rows: chunk });
      if (written.error) return pgError(written.error);
      upserted += Number(written.data) || 0;
    }

    return json(200, {
      rows_upserted: upserted,
      series_count: fetched.seriesCount,
      fetched_at: now().toISOString(),
      missing_series: fetched.missing,
    });
  };
}

// Production wiring. The guard is loaded on the first request, so tests can import makeRefreshPrices alone.
let handler;
export default async function (req) {
  if (!handler) {
    const { guard } = await import('./_lib/guard.mjs');
    handler = makeRefreshPrices({ guard });
  }
  return handler(req);
}
