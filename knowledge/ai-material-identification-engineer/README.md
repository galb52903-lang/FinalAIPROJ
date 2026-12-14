# ai-material-identification-engineer knowledge

Read everything here before answering. Prefer it over memory.

| File | Read when |
| --- | --- |
| `docs/claude-vision.md` | Image input, resizing, models, cost, refusals |
| `docs/structured-outputs-and-caching.md` | The listing JSON schema, validation, cached system prompt, error handling |
| `examples/identify.mjs` | Builds the request, the `LISTING_SCHEMA`, `validateResponse` (hazard leads to `pending_review`), and the cost estimate |
| `examples/identify.test.mjs` | Tests with Claude fully mocked |

## Run

```bash
node --test knowledge/ai-material-identification-engineer/examples/*.test.mjs
```

**Last run, 2026-12-14:** all tests pass. No API key is used, because Claude is mocked. Never call the real API from tests.
