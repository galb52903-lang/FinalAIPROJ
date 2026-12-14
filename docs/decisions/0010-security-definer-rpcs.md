# 0010. Function-only tables are written through security-definer RPCs

- **Status:** accepted
- **Date:** 2026-12-14
- **Research:** docs 04, 05

## Decision

Tables that only the server writes (`ai_usage`, `geocode_cache`, `price_index`, `agent_proposals`, `audit_log`) are written through narrow `security definer` Postgres functions. Each function:

- sets `search_path = ''`,
- has `execute` revoked from `public` and `anon`, and granted to `authenticated`,
- is called by the Netlify Function with the **user's own JWT** (`supabase.rpc(...)`),
- does one small job, for example `bump_ai_usage(kind)` only increments the caller's own row.

The functions use **no Supabase secret key at all**. There is no `SUPABASE_SECRET_KEY` environment variable. `authenticated` users get no insert, update or delete grant on these tables.

## Why

The secret key bypasses RLS, so a bug or leak in any function would expose every table. A narrow RPC can do only what its body does, whatever the caller sends. Worked example: `knowledge/supabase-data-engineer/examples/0002_ai_usage_rpc.sql`, with tests in `rls-test.sql`.

## Consequences

- Every function-only table needs its own RPC, a grant and an RLS test.
- A role check inside the RPC (`is_super_admin()`) protects the super-admin tables (`agent_proposals`, `audit_log`).
- **Open point:** the scheduled `refresh-prices` function has no user JWT, so it cannot call a `price_index` RPC as a user. See "Decisions for the user" in the step 11 report; until resolved, `price_index` is refreshed by a super admin's call or a Supabase-side job.
