# api-integration-expert knowledge

Read everything here before answering. Prefer it over memory.

| File | Read when |
| --- | --- |
| `docs/open-meteo-geocoding.md` | Turning a city or ZIP into coordinates; terms and attribution |
| `docs/bls-ppi.md` | The daily price refresh, series, preliminary values |
| `docs/epa-warm.md` | CO2e factors and units |
| `examples/geocode.mjs`, `geocode.output.txt` | A live call and its result |
| `examples/bls-ppi.mjs`, `bls-ppi.output.json` | A live v1 call, the 12-month change, and the WPU0661 "does not exist" warning |
| `examples/warm_extract.py`, `warm-v16.json` | WARM spreadsheet to JSON |

## Run (live network calls; this environment needs the proxy flags)

```bash
NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node knowledge/api-integration-expert/examples/geocode.mjs
NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node knowledge/api-integration-expert/examples/bls-ppi.mjs
```

- **On Netlify, no proxy flags are needed.**
- **Last run, 2026-12-14:** both returned real data. The outputs are saved next to the scripts.
- **Tests never call the live APIs.** Use the saved outputs as fixtures.
