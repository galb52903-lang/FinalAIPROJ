---
name: external-api-caching
description: "Call Circlo's external data APIs (Open-Meteo Geocoding, BLS) within their terms and cache results in Postgres. Use for geocoding, price data and their fixtures."
---

# External api caching

## Open-Meteo Geocoding

- **Request.** `GET https://geocoding-api.open-meteo.com/v1/search?name=<city or ZIP>&count=1&countryCode=US&language=en`. No key.
- **Response fields:**
  - `results[].name`, `latitude`, `longitude`,
  - `admin1` (state), `admin2` (county),
  - `postcodes[]`, `timezone`.
- **Tested 2026-12-14.** `name=33139` returned Miami Beach, 25.79065, −80.13005.
- **Terms.**
  - The free API is **non-commercial only**: under 10,000 calls a day, 5,000 an hour and 600 a minute.
  - Data is CC BY 4.0, so credit Open-Meteo on the Resources page.
  - A commercial launch needs their paid plan.
- **Caching.** Store results in `geocode_cache`, keyed by the normalized query. Never geocode the same ZIP twice.

## BLS Public Data API

- **Request.** `POST https://api.bls.gov/publicAPI/v1/timeseries/data/` (v2 path with `registrationkey` when `BLS_API_KEY` is set), `Content-Type: application/json`, body `{"seriesid":[...],"startyear":"YYYY","endyear":"YYYY"}`.
- **Limits.**
  - v1: 25 queries a day, 25 series per query, 10 years.
  - v2: 500 queries a day, 50 series per query, 20 years.
  - Both: 50 requests per 10 s.
- **Errors.** `status` can be `REQUEST_SUCCEEDED` even when `message` includes "Series does not exist". Always check `message` and empty `data`.
- **Values.** The latest value carries footnote `P` (preliminary; revised for up to 4 months).
- **Caching.** One scheduled refresh a day writes `price_index`. Pages read only from the cache.

## Rules

- Record real responses as fixtures in tests/fixtures/ with the date fetched.
- Timeouts of 10 s or less. Fall back to cached data, and say "prices as of <date>".
