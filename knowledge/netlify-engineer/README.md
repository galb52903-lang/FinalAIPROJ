# netlify-engineer knowledge

Read everything here before answering. Prefer it over memory.

| File | Read when |
| --- | --- |
| `docs/functions.md` | Any function: type, limits, config, background, scheduled, streaming |
| `docs/env-secrets-headers.md` | Env vars, secret flags, `_headers`, site protection |
| `docs/pricing-credits.md` | Any deploy decision; the credit budget |
| `examples/netlify.toml` | The model config: publish `public`, functions dir, background and schedule, `/api/*` redirect |
| `examples/refresh-prices.mjs` | A scheduled function that reads `next_run` |
| `examples/check-config.py` | Validates the toml and estimates the monthly credits |

## Run

```bash
python3 knowledge/netlify-engineer/examples/check-config.py
node --check knowledge/netlify-engineer/examples/refresh-prices.mjs
```

**Last run, 2026-12-14:** the config is valid. The script printed `estimated credits: 272 of 300 (deploys 180, compute 20, bandwidth 60, requests 12)` and `most deploys this month with that other usage: 13`.

**Lesson:** `_headers` does not cover function responses, so functions must set their own headers.
