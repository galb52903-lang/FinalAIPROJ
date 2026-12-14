# The browser client, sessions, PKCE and redirect URLs

> Sources, retrieved 2026-12-14:
> - https://supabase.com/docs/reference/javascript/initializing
> - https://supabase.com/docs/guides/auth/sessions
> - https://supabase.com/docs/guides/auth/sessions/pkce-flow
> - https://supabase.com/docs/guides/auth/redirect-urls
> - https://supabase.com/docs/reference/javascript/auth-getsession
> - https://supabase.com/docs/reference/javascript/auth-getclaims
> - https://supabase.com/docs/reference/javascript/auth-exchangecodeforsession
> - https://supabase.com/docs/guides/api/api-keys (see also `knowledge/supabase-data-engineer/docs/keys-auth-and-plan.md`)

## The browser client

```js
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
});
```

- **Use only the publishable key** (`sb_publishable_…`). It maps to the `anon` role. With a user session, requests run as `authenticated`, and RLS decides.
- **Never use the secret key** (`sb_secret_…`, which bypasses RLS). It is rejected from browsers anyway.
- `persistSession` stores the session in `localStorage`. `autoRefreshToken` refreshes it before the access token expires, and it "pauses while the tab is hidden".

## PKCE vs implicit

| | Implicit (supabase-js default) | PKCE (Circlo) |
| --- | --- | --- |
| What comes back to the page | access and refresh tokens in the URL `#fragment` | a `?code=` that is exchanged with `exchangeCodeForSession` (automatic with `detectSessionInUrl`) |
| Code lifetime | – | "validity of 5 minutes and can only be exchanged for an access token once" |
| Device | any | **the same browser that started the flow** ("The code verifier is created and stored locally") |

- **Why PKCE:** tokens never appear in URLs, browser history or the `Referer` header.
- **The cost:** a flow must finish in the same browser.
  - **Google sign-in** always does, because it is one redirect chain.
  - **Email links** might not, so Circlo's email templates use **token-hash links** with `verifyOtp` (see `email-password.md`).
- **Two PKCE flows in two tabs overwrite each other's verifier.** The option `experimental: { appendPkceFlowIdToRedirects: true }` fixes this. It is experimental, and Circlo does not need it.

## Sessions

- **Access tokens** are JWTs. The default is **1 hour**, and Supabase recommends keeping it. Values below 5 minutes are not recommended.
- **Refresh tokens** never expire but are single-use, with a 10 s reuse interval.
- **Sessions last until sign-out** by default. An inactivity timeout and a time-box are optional settings.
- **Signing out cannot revoke an access token that was already issued.** That is why every Netlify Function re-reads `profiles.role` from the database on every request (decision 0010, `function-auth-guard`).
- **`getSession()` reads local storage and is not authenticated.** Never trust it on a server.
  - Functions use **`getClaims(token)`**, which verifies against the JWKS. Without an asymmetric signing key it falls back to calling the Auth server.
  - **Turn on asymmetric JWT signing keys** (Supabase > Settings > JWT Keys; the exact menu name is unverified).

## Redirect URLs (Supabase > Authentication > URL Configuration)

- **Site URL** is the fallback "when no allowed redirect URL applies". Change it from `http://localhost:3000` to the production URL.
- **Redirect URLs** is the allow-list for `redirectTo` and `emailRedirectTo`. Wildcards work:
  - `*` matches non-separator characters (the separators are `.` and `/`),
  - `**` matches anything.
- Supabase recommends "setting the exact redirect URL path for your site URL in production".
- **Netlify:** set the Site URL to the official URL, and use `http://localhost:3000/**` and `https://**--my_org.netlify.app/**` for local development and previews.
  - Circlo has **Deploy Previews off** (docs/05), so no preview wildcard is added.
  - Circlo's local dev port is **8888** (`netlify dev`).
- **On an auth error,** the user is still redirected, with `error_code` and `error_description` in the URL.

## Circlo's exact URL list

Replace `<site>` with the Netlify site name.

| Setting | Value |
| --- | --- |
| Site URL | `https://<site>.netlify.app` |
| Redirect URL | `https://<site>.netlify.app/auth/callback` |
| Redirect URL | `https://<site>.netlify.app/auth/confirm` |
| Redirect URL | `https://<site>.netlify.app/auth/update-password` |
| Redirect URL | `http://localhost:8888/**` (development only; remove before a commercial launch) |

## iPhone Home Screen app

- An installed PWA that opens `accounts.google.com` may finish the redirect in Safari rather than in the installed app. Its storage, and so the PKCE verifier and the session, differ from the app's.
- **This is not covered by the Supabase docs, so it is unverified.** Test Continue with Google on an installed iPhone PWA before launch.
- If the sign-in lands in Safari, the fallback is a "Log in with email" link, and the UI tells the user to open Circlo from the Home Screen again.
