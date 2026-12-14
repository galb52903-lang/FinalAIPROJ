# trust-safety-expert knowledge

Read everything here before answering. Prefer it over memory.

| File | Read when |
| --- | --- |
| `docs/epa-rcra-hazardous-waste.md` | The prohibited list, hazard prompt wording, policy text |
| `examples/prescreen.mjs` | The keyword pre-screen and `decideStatus` (declaration, AI flag and pre-screen; any doubt goes to review) |
| `examples/prescreen.test.mjs` | Tests |
| `examples/review-queue-decisions.md` | How an admin decides queued listings, with reasons |

## Run

```bash
node --test knowledge/trust-safety-expert/examples/*.test.mjs
```

**Last run, 2026-12-14:** 4 of 4 pass (the word-boundary test was added while writing the review-queue example).

The pre-screen is not a security boundary (see the OWASP LLM notes in `knowledge/security-engineer/docs/`). It only routes listings to human review.
