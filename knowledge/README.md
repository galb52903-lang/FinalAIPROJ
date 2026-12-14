# Knowledge folders

Each of the 15 agents in `.claude/agents/` has its own folder here. Every agent file has a **Before you answer** section telling it to read its whole folder first and to prefer it over memory.

```
knowledge/<agent-name>/
  README.md    what to read when, how to run the examples, last run results and lessons
  docs/        notes from official documentation; each starts with its source link and "Retrieved <date>"
  examples/    2–4 small, correct worked examples; runnable ones were run and their results recorded
```

## Run every runnable example (2026-12-14: all pass)

```bash
node --test knowledge/*/examples/*.test.mjs                     # 24 unit tests: scoring, identify, agent console, auth guard, pre-screen
bash knowledge/supabase-data-engineer/examples/run-rls-test.sh   # RLS on a throwaway local Postgres
node knowledge/ui-designer-apple-liquid-glass/examples/contrast-check.mjs
node knowledge/matching-pricing-engineer/examples/rank-demo.mjs
python3 knowledge/netlify-engineer/examples/check-config.py
python3 knowledge/agent-builder/examples/validate-team.py --require-before-you-answer
NODE_PATH=/opt/node-tools/node_modules node knowledge/pwa-mobile-engineer/examples/offline-test.mjs
```

- **The QA example needs `@axe-core/playwright`.** See `qa-engineer/README.md`.
- **The geocoding and BLS examples make live calls.** See `api-integration-expert/README.md`.
- **No example uses a real secret.** Claude, GitHub and Supabase are mocked or stubbed.

## Corrections found while building step 8

| Found | Fixed in |
| --- | --- |
| HIG says no Liquid Glass in the content layer; the skill said "glass bars and cards" | `apple-hig-design` skill, Sable's agent file, roster |
| An admin UPDATE needs a SELECT policy that lets the admin see the row | RLS example and the `supabase-rls-and-storage` skill |
| Supabase existing projects auto-grant new tables to anon and authenticated, so revoke first | RLS example and skill |
| v1 colour tokens failed contrast over dark photos | `contrast-check.mjs` tokens |
| The PWA demo used `innerHTML` for listing titles (XSS) | `offline-demo/index.html` now uses `textContent` |
| Netlify `_headers` does not apply to function responses | netlify and security notes |
| Playwright `route()` misses requests handled by a service worker | QA example now blocks service workers |
| CO2e used the buyer's material, not the listing's | `scoring.mjs`, `rank-demo.mjs` |
| The Claude 5.5 models use the high-resolution image tier (2576 px) | Vision note: 1568 px is kept as a cost choice |
