# BLS Public Data API: Producer Price Index

> Sources: https://www.bls.gov/developers/ · https://www.bls.gov/developers/api_faqs.htm · Retrieved 2026-12-14.
> The bls.gov pages refuse automated readers ("Access Denied ... bot activity"), and data.bls.gov is blocked by this environment. The limits below were recorded in docs/01 and decision 0009. The response details come from real API calls (`examples/bls-ppi.output.json`).

## Versions

| | v1 | v2 |
| --- | --- | --- |
| Key | none | `registrationkey` (free registration). Stored as Netlify `BLS_API_KEY`. |
| Daily queries | 25 | 500 |
| Extras | — | `catalog` (series titles), `calculations` (percent changes), `annualaverage` |

- **Circlo uses v1 first** (decision 0009): one cached query a day for all series.

## Request

```
POST https://api.bls.gov/publicAPI/v1/timeseries/data/
{"seriesid":["WPU1012","WPU081","WPU0912"],"startyear":"2025","endyear":"2026"}
```

## Response facts (seen 2026-12-14)

- **`status: "REQUEST_SUCCEEDED"` can still contain per-series problems in `message`,** for example `"Series does not exist for Series WPU0661"`. Always check `message`, not only `status`.
- **Each data point has** `year`, `period` (`M01`–`M12`; `M13` is the annual average), `value` (a string) and `latest: "true"`.
- **Footnote `P` means preliminary:** "All indexes are subject to monthly revisions up to four months after original publication." Show "(preliminary)" and recompute daily.
- **The PPI is an index (for example a base of 1982=100), not dollars.** Circlo shows only the trend, for example "+14.8% over 12 months". It never shows a dollar value derived from the index.

## Series used (values from the 2026-12-14 run; titles NOT confirmed)

| Series | Oct 2026 | 12-month change | Intended category |
| --- | --- | --- | --- |
| WPU1012 | 593.62 (P) | +14.8% | Iron and steel scrap |
| WPU081 | 275.584 | +6.4% | Lumber |
| WPU0912 | 263.456 | +23.9% | Paper and paperboard (to confirm) |

**Open question:** confirm the titles (v2 `catalog: true`), and find series for plastic resin and construction materials.
