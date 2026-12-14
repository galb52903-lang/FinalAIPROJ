# 0014. Login design: PKCE, token-hash email links, profiles by trigger, one business per user

- **Status:** accepted (the user, step 11 answers, 2026-12-14)
- **Date:** 2026-12-14
- **Research:** docs 04, 05, 06; knowledge/supabase-auth-engineer/docs/

## Decision

1. **Sign-in methods.**
   - Email and password, plus **Continue with Google** (`signInWithOAuth`, provider `google`, default scopes only).
   - **Confirm email stays on.**
   - Anonymous sign-ins and manual identity linking stay **off**.
   - Same-email Google and password identities are linked automatically by Supabase.
2. **Browser client.**
   - `createClient(SUPABASE_URL, publishable key, { auth: { flowType: 'pkce', detectSessionInUrl: true } })`.
   - Sign out is `scope: 'local'` (this device).
3. **Email links** use custom templates with `token_hash` links to `/auth/confirm`. The page calls `verifyOtp` when the user taps **Confirm**, so links work on any device and survive mail scanners.
4. **Profiles.**
   - A trigger on `auth.users` creates `profiles` with role `user`. The role is never read from metadata.
   - Users cannot change `role` or `business_id`: there is no column grant, and a guard trigger blocks it anyway.
   - The super admin is promoted only by `supabase/manual/promote-super-admin.sql`, run in the SQL Editor.
5. **One business per user in the MVP,** created with the `create_business()` RPC. Team invitations come later.
   - **Password rule:** at least 10 characters, with letters and digits (Supabase: Authentication > Providers > Email).
6. **Review queue.** A super admin publishes or rejects a flagged listing only through `review_listing()`, which writes `audit_log`. There is no direct admin update policy.
7. **Published photos.** A storage select policy lets anyone read files in the folder of a **published** listing, so the browser creates the signed URLs itself.
   - This replaces "signed URLs created server-side" in docs/04: there is no secret key to do that (decision 0010).
8. **Price refresh (the decision 0010 open point, as the user answered in step 11).**
   - Until launch, the super admin triggers the daily refresh from the Agents page, so `upsert_price_index()` runs with their JWT and checks `is_super_admin()`.
   - The scheduled function stays off.
9. **Custom SMTP before real users.**
   - Supabase's built-in email reaches only project team members, at 2 emails an hour.
   - Before anyone outside the team signs up with email or resets a password, the user sets up custom SMTP in Supabase (Authentication > SMTP). The SMTP password lives only there.
   - A team-only demo may use the built-in sender plus Continue with Google.

## Why

- **PKCE** keeps tokens out of URLs. Its weakness, that a flow must finish in the same browser, does not affect Google sign-in, and token-hash email links avoid it for email.
- **Server-side role checks.** A trigger plus column grants means no client path can create an admin. Reading the role from `profiles` on every request takes effect at once; a role in the JWT would not.
- **One business per user** avoids an invitation and membership model in the MVP, while every policy is still written per business.
- **Without a secret key,** the browser can create signed URLs only if a storage policy allows it. The policy is scoped to published listings, so drafts stay private.

## Consequences

- **Manual set-up** is in docs/build-plan.md, under "Manual steps": Supabase URL configuration, email templates, SMTP, password rules, the Google provider, and the Google Cloud OAuth client.
- **Residual risks the user accepted for the MVP (step 11 answers):**
  - A user can skip the AI and enter `hazard_flag = false` themselves. This is mitigated by the database keyword prescreen, the declaration, and three reports hiding a listing.
  - The first caller can seed a wrong `geocode_cache` entry. The cache is insert-only, and the super admin can delete entries.
- **Account deletion** removes the profile (cascade). Removing listings and anonymizing messages (docs/06) still needs a `delete_my_account()` RPC: a handoff.
- **To test before launch:** Continue with Google from an installed iPhone Home Screen app. The redirect may finish in Safari.
