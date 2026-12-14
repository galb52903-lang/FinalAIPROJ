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

## The real migrations (step 11)

- **The worked examples here are small.** The project's real schema is in `supabase/migrations/`: 5 files, run in name order in the Supabase SQL Editor.
- **Its tests are in `tests/db/`:**
  - `bash tests/db/run-db-tests.sh` applies every migration on local Postgres, on top of `tests/db/supabase-shim.sql`.
  - The shim mimics Supabase's default grants, so the revokes are tested.
  - It runs `tests/db/rls.test.sql`: grants and RLS switches (section 0), plus allow and deny checks for every policy and RPC.
- **Last run, 2026-12-14:** `ALL DB TESTS PASSED`.
- **Lessons:**
  - **A BEFORE trigger runs before the RLS `with check`.** The listings trigger can therefore turn a member's "publish" of a flagged listing into `pending_review`, instead of failing.
  - **Inside a `security definer` function, `current_user` is the owner.** Triggers use `current_user in ('anon','authenticated')` to tell a direct client write from a reviewed RPC write.
  - **Trigger functions fire even when `execute` is revoked from the caller.** Test 1 inserts into `auth.users` as `supabase_auth_admin`.
  - **Check grants directly** (`has_column_privilege`). Otherwise a test can pass because a second layer, such as a trigger, caught the problem.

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
