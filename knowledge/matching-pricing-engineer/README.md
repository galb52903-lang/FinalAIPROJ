# matching-pricing-engineer knowledge

Read everything here before answering. Prefer it over memory. The data sources (Open-Meteo, BLS, WARM) are documented in `knowledge/api-integration-expert/docs/`.

| File | Read when |
| --- | --- |
| `docs/scoring-spec.md` | Any change to filters, weights, reasons, price insight or CO2e |
| `examples/scoring.mjs` | The pure functions: `haversineMiles`, `matchScore`, `ppiChangePct`, `priceLabel`, `co2eAvoided` |
| `examples/scoring.test.mjs` | 5 tests with real coordinates |
| `examples/rank-demo.mjs`, `rank-demo.output.txt` | Ranks three listings for one buyer and prints the result-card text |

## Run

```bash
node --test knowledge/matching-pricing-engineer/examples/*.test.mjs
node knowledge/matching-pricing-engineer/examples/rank-demo.mjs
```

- **Last run, 2026-12-14:** 5 of 5 pass. The best match is HDPE offcuts in Miami Beach, scoring 95.
- **Lessons from writing the demo (now fixed in `scoring.mjs` and the spec):**
  - CO2e was computed with the buyer's material instead of the listing's.
  - "0 miles away" became "Less than 1 mile away".
  - Equal scores now break ties by distance.
