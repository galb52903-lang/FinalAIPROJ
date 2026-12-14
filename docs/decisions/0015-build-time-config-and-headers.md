# 0015. Build-time browser config and generated security headers

- **Status:** proposed
- **Date:** 2026-12-14
- **Research:** docs/04-architecture.md (Headers, generated files and config), docs/architecture-plan.md §1

## Decision

`scripts/build.mjs` runs on every Netlify build and writes two gitignored files from environment variables:

- `public/config.js` with `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `BUILD_ID`. The build fails if the key is not `sb_publishable_…` or a Supabase secret-key variable exists.
- `public/_headers` from the human-reviewed template `scripts/_headers.template`, with the exact Supabase origin in `connect-src` and `img-src`.

The browser loads supabase-js from a vendored, pinned file in `public/vendor/`, not a CDN.

## Why

- No key is hard-coded, and there is no runtime `/api/config` call. The service worker can precache `config.js`, so the app starts offline.
- The CSP names one Supabase project, not `*.supabase.co`. A wildcard would let injected script send data to any Supabase project.
- The template sits in `scripts/`, outside the agent allow-list (decision 0007), so it stays human-reviewed like `public/_headers` was.

## Consequences

- `public/_headers` is no longer a committed file. Decisions 0007 and 0011 still deny agents `public/_headers`; the real source is the template.
- `netlify dev` needs `npm run build` first, so the two files exist locally.
- Changing the Supabase project needs a redeploy (15 credits).
