---
name: netlify-functions
description: "Build and configure Netlify Functions for Circlo: synchronous, streaming, background and scheduled; limits and local dev. Use for any file in netlify/functions/."
---

# Netlify functions

## Limits (docs.netlify.com, read 2026-12-14)

| Kind | Limit |
| --- | --- |
| Synchronous | 60 s |
| Streaming | 60 s and a 20 MB response; return a `ReadableStream` body |
| Background | 15 min. The client gets 202 immediately. Request payload up to 256 KB. Retried after 1 min, then 2 min, so make it **idempotent**. |
| Scheduled | 30 s |
| Buffered request or response | 6 MB (about 4.5 MB of binary after base64) |
| Memory | 1024 MB by default |

## Patterns

- **Modern syntax.** `export default async (req: Request, context: Context) => Response`, plus `export const config = { path: "/api/..." }`.
- **Background.** Set `config.background = true` (or the legacy `-background` file suffix). Pass only an ID and write results to Supabase.
- **Scheduled.** Set `config.schedule` with a cron expression (the daily BLS refresh).
- **Environment.** Read secrets from `process.env`, set in the Netlify UI with scope Functions and "Contains secret values". Never import them into front-end code.
- **Shared helpers** live in netlify/functions/_lib/:
  - auth guard,
  - rate limit,
  - Claude client,
  - GitHub client,
  - Supabase client,
  - JSON error helper.
- **Local dev.** `netlify dev` serves the site and functions on http://localhost:8888.

## Rules

Every function:

- starts with the auth guard (except public read endpoints),
- validates input,
- returns JSON errors with correct status codes,
- never logs secrets or tokens.
