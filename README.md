# Circlo

B2B marketplace for surplus industrial materials, delivered as an installable PWA. Static front end in `public/`, Netlify Functions in `netlify/functions/`, data and login in Supabase. Project rules: `CLAUDE.md`. Research: `docs/README.md`. Build plan: `docs/architecture-plan.md`.

> Skeleton written in step 12, wave 1. Other experts add their own sections (features, tests, the Agent Console) after the wave 2 review.

## Deploy from a fresh clone

Do the manual steps in `docs/build-plan.md` sections A to C first (Supabase project, Auth settings, Google client). Nothing there needs a secret in code.

1. **Supabase.** Run the migrations in `supabase/migrations/` in file-name order in the SQL Editor (optionally `supabase/seed.sql` for demo data). Never run `tests/db/*.sql` there.
2. **Netlify site.** Add new site > Import from Git > this repository, branch `main`. Netlify reads `netlify.toml`: build command `npm run build`, publish `public`, functions `netlify/functions`.
3. **Turn Deploy Previews off** (Site configuration > Build & deploy > Deploy Previews). Do this before the first push; each production deploy costs 15 credits.
4. **Environment variables** (Site configuration > Environment variables), table below. Secrets get scope **Functions** and **Contains secret values**.
5. **Deploy** (one deploy; set the variables first so the build does not fail).
6. **Supabase URL settings.** Set Site URL and Redirect URLs to `https://<site>.netlify.app` (`docs/build-plan.md` B.4).
7. **First super admin.** Sign up in the app, then run `supabase/manual/promote-super-admin.sql` per `docs/build-plan.md` E.

## Environment variables

| Variable | Scope | Secret | Used by | Notes |
| --- | --- | --- | --- | --- |
| `SUPABASE_URL` | Builds, Functions | No | `scripts/build.mjs` (writes `public/config.js`), every function | `https://<project-ref>.supabase.co`. Build fails unless it is exactly `https://<project-ref>.supabase.co`. Also sets the exact CSP origin. |
| `SUPABASE_PUBLISHABLE_KEY` | Builds, Functions | No | `public/config.js`, every function | Must start with `sb_publishable_`; the build fails otherwise. RLS limits what it can do. |
| `ANTHROPIC_API_KEY` | Functions | **Yes** | identify-material, agent-chat, agent-propose-background | Key from a separate Anthropic workspace with a low spend limit (about $10 a month). |
| `GITHUB_TOKEN` | Functions | **Yes** | agent-approve | Fine-grained, this repository only, Contents read and write. |
| `GITHUB_REPO` | Functions | No | agent-approve | `owner/repo`; the token is only used on this repository. |
| `AGENTS_ENABLED` | Functions | No | agent functions | `true`. Set `false` to make every agent function return 503 (kill switch). |
| `BLS_API_KEY` | Functions | **Yes** (optional) | refresh-prices | Enables BLS v2. Register one before a commercial launch (decision 0013). Without it, v1 (25 queries a day) is used. |
| `BUILD_ID` | Builds | No | `scripts/build.mjs` | Optional. Defaults to Netlify's `DEPLOY_ID`. Keys the service worker cache. |

There is **no** Supabase secret-key variable (decision 0010). `npm run build` fails if any variable named `SUPABASE_SECRET*` or containing `SERVICE_ROLE` exists. Secret values are write-only in the Netlify UI, and Netlify's secret scanning fails the build if one reaches `public/`.

`.env.example` lists the names only.

## Local development

```bash
npm install
export SUPABASE_URL=https://<project-ref>.supabase.co SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
npm run dev        # runs the build, then netlify dev on http://localhost:8888
npm test           # unit and function tests, all external APIs mocked
npm run test:db    # database tests against a throwaway local Postgres
npm run test:e2e   # Playwright (config: tests/e2e/playwright.config.mjs, owned by qa-engineer)
```

`npm run dev` needs the Netlify CLI (fetched with `npx`) and a linked site (`npx netlify-cli link`) so the function secrets are available. Add `http://localhost:8888/**` to the Supabase redirect URLs while developing (remove before a commercial launch).

## What the build generates (gitignored)

- `public/config.js`: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `BUILD_ID` (decision 0015).
- `public/_headers`: `scripts/_headers.template` with the Supabase origin filled in (the build fails if the template is missing). `_headers` does not apply to function responses, so each function sets its own headers (`_lib/http.mjs` does).
- `public/data/*.json`: copies of `data/*.json`.
- `netlify/functions/_generated/agents.json`: from `scripts/build-agents.mjs`.

## Credit budget (Netlify Free plan)

| Meter | Credits |
| --- | --- |
| Production deploy | 15 each |
| Functions compute | 10 per GB-hour |
| Bandwidth | 20 per GB |
| Web requests | 2 per 10,000 |

The Free plan gives 300 credits a month. After about 92 credits of other usage, that allows about **13 production deploys a month** (estimate from `knowledge/netlify-engineer/examples/check-config.py`, run 2026-12-14: 272 of 300 with 12 deploys). Rules:

- Deploy Previews are off. No scheduled functions (the price refresh is a button on the Agents page).
- Batch changes: one push to `main` ships many commits. Do not push after every small edit.
- Every approved Agent Console proposal is a commit to `main`, so a deploy. Decision 0012 caps approvals at 12 a month, which fits the budget only if you hold other pushes. Check the Netlify usage page before a push late in the month.

Source: https://www.netlify.com/pricing/ (retrieved 2026-12-14).

## Routing

`netlify.toml` redirects, in order: `/api/agent-propose` to the background function, `/api/*` to `/.netlify/functions/:splat`, `/*` to `/index.html` (history routes; real files win).
