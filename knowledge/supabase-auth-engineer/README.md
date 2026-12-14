# supabase-auth-engineer knowledge

Read everything here before answering. Prefer it over memory. Also read `knowledge/supabase-data-engineer/docs/` (RLS, keys) and `knowledge/security-engineer/examples/auth-guard.mjs` (the guard).

| File | Read when |
| --- | --- |
| `docs/email-password.md` | Sign up, log in, forgot password, sign out, email templates, SMTP, rate limits, error codes |
| `docs/google-sign-in.md` | Continue with Google: Google Cloud client, Supabase provider, identity linking |
| `docs/sessions-redirects-and-client.md` | `createClient` options, PKCE vs implicit, sessions, Site URL and Redirect URLs, the iPhone PWA caveat |
| `docs/profiles-roles-and-rls.md` | The profiles trigger, the role rules, where each rule is enforced and tested |
| `examples/auth-client.mjs` | The browser auth layer: PKCE client options, publishable-key check, safe redirects, every auth call, friendly errors |
| `examples/function-deps.mjs` | The guard's real dependencies: a per-request supabase-js client with the publishable key and the **user's** JWT; `getClaims`, role from `profiles`, `bump_ai_usage` RPC |

The real SQL is in `supabase/migrations/`. The user runs every file, in name order, in the Supabase SQL Editor. Its tests are in `tests/db/`. The manual set-up steps are in `docs/build-plan.md`, under "Manual steps".

## Run

```bash
node --test knowledge/supabase-auth-engineer/examples/*.test.mjs   # 17 tests, no network, no keys
bash tests/db/run-db-tests.sh                                      # all migrations + RLS/RPC tests on local Postgres
node --test tests/db/*.test.mjs                                    # SQL prescreen word list = trust-safety's list
```

**Last run, 2026-12-14:** all pass (`ALL DB TESTS PASSED`).

## Lessons from building it (step 11)

- **The PKCE verifier lives in the browser that started the flow.** Email links therefore use `token_hash` with `verifyOtp`, which works on any device.
- **Supabase's built-in email reaches only project team members** (2 emails an hour). Real users need custom SMTP (decision 0014, proposed).
- **`signOut()` defaults to `global`.** Use `{ scope: 'local' }`.
- **A role-change test passed for the wrong reason at first:** the trigger caught what the column grant should have caught. `tests/db/rls.test.sql` section 0 now checks the grants themselves, with `has_column_privilege`.
- **Google's own documentation pages could not be fetched.** Google-console wording is unverified; the steps come from Supabase's Google guide.
