# Email and password: sign up, log in, forgot password, sign out

> Sources, all retrieved 2026-12-14:
> - https://supabase.com/docs/guides/auth/passwords
> - https://supabase.com/docs/reference/javascript/auth-signup
> - https://supabase.com/docs/reference/javascript/auth-signinwithpassword
> - https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail
> - https://supabase.com/docs/reference/javascript/auth-updateuser
> - https://supabase.com/docs/reference/javascript/auth-signout
> - https://supabase.com/docs/reference/javascript/auth-onauthstatechange
> - https://supabase.com/docs/guides/auth/password-security
> - https://supabase.com/docs/guides/auth/general-configuration
> - https://supabase.com/docs/guides/auth/auth-email-templates
> - https://supabase.com/docs/guides/auth/auth-smtp
> - https://supabase.com/docs/guides/auth/rate-limits
> - https://supabase.com/docs/guides/auth/debugging/error-codes

## Sign up

- `supabase.auth.signUp({ email, password, options: { data, emailRedirectTo } })`.
  - `options.data` becomes `raw_user_meta_data`. Circlo sends only `display_name`.
  - `emailRedirectTo` must be on the project's Redirect URLs list.
- "If a user account exists in the system you may get back an error message that attempts to hide this information." Treat "already registered" and "check your inbox" the same way in the UI.
- With **Confirm email** on (Authentication > Sign In / Providers > Email), the user cannot sign in until they click the link. `signUp` then returns no session.
- With Confirm email **off**, Supabase "implicitly confirms the user's email in the database". Circlo keeps it **on**: docs/06 makes a confirmed email the gate for listing, messaging and AI.

## Email links and flows

- **Two flows: implicit and PKCE.** supabase-js defaults to implicit. Circlo sets `flowType: 'pkce'` (see `sessions-redirects-and-client.md`).
- **The PKCE code exchange needs the code verifier,** which is stored in the browser that started the flow. A confirmation link opened on another device (sign up on a laptop, open the mail on a phone) fails with `flow_state_not_found` or `bad_code_verifier`.
- **Circlo therefore uses token-hash links in the email templates.** The docs' PKCE instructions give these links:
  - Confirm signup: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`
  - Reset password: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/auth/update-password`
  - The page calls `supabase.auth.verifyOtp({ token_hash, type })`. That needs no verifier, so it works on any device.
  - The docs show `verifyOtp` in a server route. Calling it from the static page is the same supabase-js method, but **running it in the browser is not shown in the docs (unverified)**. Test it on the real project.
- **Email prefetching.** Some mail scanners (for example Microsoft Defender Safe Links) open links and use up one-time tokens. Circlo's `/auth/confirm` page therefore verifies only when the user taps **Confirm**, never on page load.
- **Template variables:**
  - `{{ .SiteURL }}`,
  - `{{ .TokenHash }}`,
  - `{{ .RedirectTo }}` (the redirect passed to `signUp` or `resetPasswordForEmail`),
  - `{{ .ConfirmationURL }}`.

## Log in, sign out

- **Log in:** `signInWithPassword({ email, password })`. A wrong password returns error code `invalid_credentials`.
- **Sign out:** `signOut()` defaults to scope **`global`**, which signs the user out of **every device**. Circlo calls `signOut({ scope: 'local' })`.
  - "There is no way to revoke a user's access token jwt until it expires." Functions therefore re-read the role from the database on every request.

## Forgot password

1. **Request the email.** `resetPasswordForEmail(email, { redirectTo })`. "To prevent user enumeration, resetPasswordForEmail() doesn't reveal whether an account exists." Circlo shows the same message either way.
2. **Recover the session.** The link signs the user in with a recovery session, and `onAuthStateChange` fires `PASSWORD_RECOVERY`. With Circlo's token-hash link, `verifyOtp({ type: 'recovery' })` creates that session.
3. **Set the new password** with `updateUser({ password })`.

**Optional settings:**

- **Secure password change:**
  - **Require reauthentication**, which applies when the session is older than 24 hours. It uses `reauthenticate()` plus a nonce.
  - **Require current password**, which uses the `current_password` field.

## Password strength

- **Minimum length:** "Anything less than 8 characters is not recommended." Set it in Auth settings.
- **Required characters:** digits, lowercase, uppercase and symbols. The UI hint asks for 10 characters. Circlo recommends setting a minimum length of 10.
- **Leaked password protection** (HaveIBeenPwned) needs the **Pro plan**. Circlo is on Free (decision 0008), so it is off.

## Email delivery: the built-in SMTP is for testing only

- **Without custom SMTP,** "Supabase Auth will refuse to deliver messages to addresses that are not part of the project's team" (error `email_address_not_authorized`).
- **The built-in sender allows 2 emails per hour on every plan.**
- **Custom SMTP** works on the Free plan. Enabling it in the dashboard raises the email limit to 30 an hour, and the limit can be changed.
  - The SMTP password is a secret: it goes **only** into Supabase > Authentication > SMTP, never into code, docs or Netlify.
- **Consequence:** real users outside the team cannot sign up with email, or reset a password, until custom SMTP is set up. Google sign-in does not need email. This is a decision for the user (decision 0014, proposed).

## Rate limits (defaults)

| What | Limit |
| --- | --- |
| Sign-up, recover, resend, `/user` | 30 requests per 5 minutes per IP |
| Signup confirmation and password reset requests | 60 seconds between requests for the same user |
| Token endpoint (password, refresh, PKCE) | 150 requests per 5 minutes per IP |
| Built-in email | 2 per hour |

- Over a limit, Supabase returns HTTP 429 with `over_request_rate_limit` or `over_email_send_rate_limit`.

## Error codes Circlo maps to copy

`invalid_credentials`, `email_not_confirmed`, `user_already_exists`, `email_exists`, `weak_password`, `same_password`, `over_email_send_rate_limit`, `over_request_rate_limit`, `signup_disabled`, `email_address_invalid`, `email_address_not_authorized`, `provider_disabled`, `otp_expired`, `flow_state_expired`, `flow_state_not_found`, `bad_code_verifier`, `session_not_found`, `reauthentication_needed`, `validation_failed`.

The copy is in `examples/auth-client.mjs`, and Wren owns the wording.
