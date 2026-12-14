# Profiles, roles and row level security for auth

> Sources, retrieved 2026-12-14:
> - https://supabase.com/docs/guides/auth/managing-user-data
> - https://supabase.com/docs/guides/auth/users
> - https://supabase.com/docs/guides/database/postgres/row-level-security (notes in `knowledge/supabase-data-engineer/docs/rls.md`)
> - https://supabase.com/docs/guides/auth/jwt-fields

## What Supabase says

- **"For security, the Auth schema is not exposed in the auto-generated API."**
  - Keep user data in a `public` table that references `auth.users` with **`on delete cascade`**.
  - Reference only its primary key.
- **Create the profile with a trigger** on `auth.users`. "If the trigger fails, it could block signups, so test your code thoroughly."
  - Use `security definer set search_path = ''` and schema-qualify every name.
  - A missing schema prefix makes every sign-up fail with `Database error saving new user`.
- **"Don't insert the profile from the client after sign-up."** The table has no insert policy.
- **`user_metadata` "is editable by the user without any checks"** and must not be used "in RLS policies or authorization logic".
- **Anonymous users use the `authenticated` role,** with `is_anonymous: true` in the JWT. Circlo keeps anonymous sign-ins **off**, and still checks the flag (`public.is_permanent_user()`).
- **Policies use `(select auth.uid())`,** so the value is computed once per statement.

## Circlo's design (supabase/migrations/20261214120000_auth_profiles_businesses.sql)

| Rule | How it is enforced | Test (`tests/db/rls.test.sql`) |
| --- | --- | --- |
| Every sign-up gets a profile with role `user` | `on_auth_user_created` trigger → `handle_new_user()`; role never read from metadata | 1a, 1b |
| Users read only their own profile | policy `read own profile`; super admin reads all (`admins read all profiles`) | 3a, 3h, 3j |
| Users can never change their role or business | no column grant on `role` / `business_id` (0c), **and** `protect_profile_columns` trigger | 3d, 3e, 3i |
| A user joins a business only through `create_business()` | one business per user (decision 0014, proposed) | 2a–2e |
| Super admin is set by hand | `supabase/manual/promote-super-admin.sql` in the SQL Editor | 1 (setup) |
| Contact details: signed-in, permanent users only | `business_contacts` + `is_permanent_user()` | 4b–4d |
| Only `super_admin` reviews flagged listings | `review_listing()` checks `is_super_admin()`; no admin update policy | 5q–5v |
| Only `super_admin` uses agent tables | RPCs check `is_super_admin()`; select policy for admins only | 12a–12m |

## The role check in two places

1. **Database:** the RLS policies and RPCs call `public.is_super_admin()`, which reads `profiles.role` for `auth.uid()`.
2. **Every Netlify Function:**
   - `getClaims(token)` verifies the token,
   - the function then reads `profiles.role` with the user's own JWT (`examples/function-deps.mjs`) and returns 401, 403, 429 or 503 (`function-auth-guard`).

**The browser reads the role only to show or hide the Agents link.** That is never a security boundary.

## Why the role is not in the JWT

- **A custom access token hook could put the role into the JWT.** Circlo does not use one.
- **A role in the JWT stays valid until the token expires** (1 hour), so a demoted admin would keep access.
- **Reading the role from `profiles` on every request** takes effect at once.
