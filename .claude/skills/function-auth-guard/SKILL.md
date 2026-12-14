---
name: function-auth-guard
description: "Verify the caller in every Circlo Netlify Function: Supabase token, role from the database, and rate limits. Use when writing or reviewing any function."
---

# Function auth guard

## Steps

1. Read `Authorization: Bearer <access_token>`. If it is missing, return 401.
2. Create a Supabase client **per request** with `SUPABASE_URL`, the **publishable** key and `global.headers.Authorization = Bearer <token>`, so every query and RPC runs as the caller under RLS (worked example: `knowledge/supabase-auth-engineer/examples/function-deps.mjs`). Call `supabase.auth.getClaims(token)`. It verifies the JWT against the project's JWKS and is preferred over `getUser`, which calls the Auth server every time. If verification fails, return 401.
3. Load `profiles.role` for `claims.sub` **from the database**. Never trust a role sent by the client or stored in user-editable metadata.
4. For super_admin-only endpoints, return 403 unless the role is `super_admin`.
5. Increment the daily counter with the `bump_ai_usage(kind)` RPC, called with the user's JWT (decision 0010), and compare the result with the limit. The AI identification limit is 10 a day, or 30 for verified businesses (decision 0006), so read the business's `verification` first. Over the limit returns 429 with a friendly message.
6. If `AGENTS_ENABLED` is `false`, agent endpoints return 503.

## Never

- Use the Supabase secret key (`sb_secret_…`) for user requests. It bypasses RLS.
- Return stack traces or token contents in errors.

## Tests

For every function: 401 without a token, 401 with a bad token, 403 with the wrong role, 429 over the limit, and 200 for the happy path.
