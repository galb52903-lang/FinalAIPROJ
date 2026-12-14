# Open-Meteo Geocoding API

> Sources: https://open-meteo.com/en/docs/geocoding-api · https://open-meteo.com/en/terms · Retrieved 2026-12-14

## Endpoint

```
GET https://geocoding-api.open-meteo.com/v1/search?name=33139&count=1&language=en&countryCode=US&format=json
```

| Parameter | Notes |
| --- | --- |
| `name` (required) | A place name or **postal code**. You can append `, <country or admin1>`, for example `Miami, FL`. |
| `count` | Default 10, maximum 100. Circlo uses 1. |
| `language` | Default `en`, lower-case |
| `countryCode` | ISO-3166-1 alpha-2. **Always send `US`** to avoid same-named places abroad. |
| `format` | `json` (default) or `protobuf` |

- **Each result has** `name`, `latitude`, `longitude`, `admin1`/`admin2` (state and county), `country_code` and `postcodes`.
- **No match returns no `results` key.** Treat that as "We couldn't find that city or ZIP".
- **The ran output is in `examples/geocode.output.txt`:**
  - ZIP 33139 gives Miami Beach (25.79065, -80.13005);
  - "Fort Lauderdale, FL" gives 26.12231, -80.14338 (Broward);
  - nonsense gives null.

## Terms: this matters for Circlo

| Free API | Limit |
| --- | --- |
| Per minute | 600 calls |
| Per hour | 5,000 calls |
| Per day | 10,000 calls |

- **Non-commercial use only,** as defined by Creative Commons. Data is CC BY 4.0, so attribution is required.
- **Commercial use needs a paid plan,** an API key and the `customer-` host prefix. Circlo is a business, so this is a **decision for the user before launch**. It is listed in docs/README open questions.

## How Circlo calls it

- **Only from the `geocode` Netlify function,** never from the browser, so results can be cached.
- **Cache in Postgres `geocode_cache(query_normalized primary key, lat, lon, label, fetched_at)`** and reuse it forever. A business address is geocoded once, at signup.
- **Show "Location data by Open-Meteo.com (CC BY 4.0)"** on the About screen.
