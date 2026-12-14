# Row Level Security

> Source: https://supabase.com/docs/guides/database/postgres/row-level-security · Retrieved 2026-12-14

## Rules

- **Enable RLS on every table in an exposed schema (`public`).**
  - A table without RLS is readable and writable by any role that has a grant on it.
  - With RLS on and no policy, the publishable key sees nothing.
- **Grants come before policies.**
  - Postgres checks table grants first, then RLS.
  - A missing grant returns a *permission error*, including for `service_role`.
  - A policy that matches nothing returns an *empty result*.
  - Check the grant before you debug the policy.
- **Revoke the default grants.**
  - On existing projects, a new `public` table starts with every privilege granted to `anon`, `authenticated` and `service_role`: select, insert, update, delete, truncate, references and trigger.
  - Adding policies does not take those grants back. Run `revoke all on table … from anon, authenticated;` and then grant only what the app needs, in the **same migration** as the policies.
- **Roles.**
  - `anon` is a signed-out request.
  - `authenticated` is a signed-in request.
  - Supabase Auth *anonymous users* use `authenticated`, with `is_anonymous` in the JWT.
  - `service_role` has BYPASSRLS, so policies never apply to the secret key.
- **Wrap auth functions in a select**, for example `using ((select auth.uid()) = user_id)`. Postgres can then cache the value per statement.
- **`using (true)` to `anon`** gives every visitor every row the grant reaches. Use it only for data that is meant to be public.
- **Views bypass RLS by default,** because they are created by `postgres` as security definer. A view over a protected table leaks every row.
- **Test every policy.**
  - Put `.sql` files under `supabase/tests/` that assert allow and deny for select, insert, update and delete, for both anon and authenticated.
  - Use pgTAP: `select plan(n); select ok(...)`.

## Circlo lessons (from `examples/`, ran 2026-12-14)

- **An UPDATE policy only reaches rows the caller can SELECT.** The admin "approve listing" update did nothing until a separate `admins read all listings` select policy was added.
- **Make `profiles.role` impossible to self-edit with a column grant:** `grant update (display_name) on profiles`, with no grant on `role`. This is safer than a policy alone.
- **`security definer` helper functions** need `set search_path = ''`, and execute should be revoked from `public` and `anon`.
- **Function-only tables are written through narrow RPCs, not a secret key** (decision 0010). `ai_usage`, `geocode_cache`, `price_index`, `agent_proposals` and `audit_log` have no insert, update or delete grant for `authenticated`. A `security definer` function with `set search_path = ''` does the one write, and `execute` goes only to `authenticated`. See `examples/0002_ai_usage_rpc.sql` (`bump_ai_usage`). Test that anon is denied, that the caller touches only their own row, that direct writes fail, and that bad input is rejected.
