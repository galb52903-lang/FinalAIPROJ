---
name: supabase-auth
description: "Build and review Circlo's Supabase Auth: email and password sign-up, log in, forgot password and sign out, Continue with Google, PKCE and redirect URLs, the profiles role, and the dashboard settings. Use for any login, session or role change."
---

# Supabase Auth

## Rules (supabase.com Auth docs, read 2026-12-14; notes in knowledge/supabase-auth-engineer/docs/)

- **Keys.**
  - The browser uses only `SUPABASE_URL` and the publishable key (`sb_publishable_…`).
  - Nothing in Circlo uses the secret key, and no function has a secret-key environment variable (decision 0010).
- **Client.** `createClient(url, publishableKey, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true } })`.
- **Sign up.**
  - `signUp({ email, password, options: { data: { display_name }, emailRedirectTo } })`.
  - Keep **Confirm email** on. Treat "already registered" like "check your inbox".
- **Email links.**
  - Templates use `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email` (or `type=recovery`).
  - The page calls `verifyOtp({ token_hash, type })` **when the user taps Confirm**, not on load, because mail scanners use up links.
- **Log in.** `signInWithPassword`.
- **Google.**
  - `signInWithOAuth({ provider: 'google', options: { redirectTo } })` with no extra scopes.
  - Same-email identities are linked automatically.
- **Forgot password.**
  - `resetPasswordForEmail(email, { redirectTo })`, with the same message whether or not the account exists.
  - Then `updateUser({ password })`.
- **Sign out.** `signOut({ scope: 'local' })`; the default `global` signs out every device.
- **Redirects.**
  - Every `redirectTo` must be on Supabase's Redirect URLs list.
  - The Site URL is the production Netlify URL.
  - Only same-origin `next` paths are allowed (no `//host`).
- **Profiles.**
  - A `security definer set search_path = ''` trigger on `auth.users` creates the profile with role `user`.
  - Never read a role from `user_metadata` (user-editable).
  - Users get no update grant on `role` or `business_id`, and a guard trigger blocks it anyway.
  - The super admin is promoted only by `supabase/manual/promote-super-admin.sql`.
- **Functions.** Verify with `getClaims(token)`, then read the role from `profiles` with the user's own JWT (see `function-auth-guard`). `getSession()` is never trusted on a server.
- **Email delivery.**
  - The built-in SMTP sends only to project team members, 2 emails an hour.
  - Real users need custom SMTP. The SMTP password and the Google client secret go **only** into the Supabase dashboard.

## Checklist for any auth change

- [ ] The browser code contains no key except the publishable key, and `assertPublishableKey` passes.
- [ ] Every new `redirectTo` is on the Redirect URLs list and in `docs/build-plan.md`.
- [ ] Error codes map to Wren's copy; no raw server message is shown.
- [ ] RLS tests in `tests/db/rls.test.sql` cover any new table or policy (allow and deny), and `bash tests/db/run-db-tests.sh` passes.
- [ ] `node --test knowledge/supabase-auth-engineer/examples/*.test.mjs` passes.
- [ ] security-engineer has reviewed the change; Sable and Wren have reviewed any auth screen.
