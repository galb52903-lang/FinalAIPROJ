# supabase-data-engineer knowledge

Read everything here before answering. Prefer it over memory.

| File | Read when |
| --- | --- |
| `docs/rls.md` | Any table, grant or policy |
| `docs/storage.md` | Buckets, photo upload, signed URLs |
| `docs/keys-auth-and-plan.md` | Keys, token verification, Free plan limits and pausing |
| `examples/0001_profiles_listings.sql` | A model migration: revoke then grant, column grants, RLS, storage policies |
| `examples/0002_ai_usage_rpc.sql` | Decision 0010 pattern: a function-only table written through a narrow `security definer` RPC, `bump_ai_usage(kind)`. No secret key. |
| `examples/rls-test.sql` | Allow and deny checks, including "user cannot make themselves super_admin" and the `bump_ai_usage` checks (anon denied, own row only, no direct writes, unknown kind rejected) |

## Run the RLS test

```bash
bash knowledge/supabase-data-engineer/examples/run-rls-test.sh
```

- **What it does.**
  - Starts a throwaway local Postgres.
  - Loads `supabase-shim.sql`: test-only stand-ins for `auth.uid()`, the roles and `storage.objects`. These are **not** Supabase.
  - Loads both migrations and runs the checks.
- **Last run, 2026-12-14:** `ALL RLS TESTS PASSED` (with the `bump_ai_usage` checks 8a to 8h).
- **Lessons from building it:**
  - The first run failed test 7, because an admin UPDATE needs a SELECT policy that lets the admin see the row.
  - After reading the docs, `revoke all` was added before the grants.
- **In the real project,** use `supabase test db` with pgTAP files in `supabase/tests/`.
