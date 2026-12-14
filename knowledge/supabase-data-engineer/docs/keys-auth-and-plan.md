# API keys, verifying users, Free plan limits

> Sources are given under each section below. All were retrieved 2026-12-14.

## API keys

> Source: https://supabase.com/docs/guides/api/api-keys · Retrieved 2026-12-14

| Key | Where | Notes |
| --- | --- | --- |
| Publishable `sb_publishable_…` | Browser, app, source code | Safe to expose. Maps to the `anon` role, so it reaches only what RLS allows. |
| Secret `sb_secret_…` | Your servers only | Maps to `service_role` and bypasses RLS. Returns 401 when sent from a browser (detected by User-Agent). |
| Legacy `anon` / `service_role` JWTs | — | **Deprecated in early 2027.** Use the new keys. |

- **The publishable key does not make the user anonymous.** The app sends the key, and the user's own JWT identifies them.
- **Keys never go in source code.** Read them by name from the environment.

## Verifying the caller in a Netlify Function

> Source: https://supabase.com/docs/reference/javascript/auth-getclaims · Retrieved 2026-12-14

- **`supabase.auth.getClaims(token)`** verifies the JWT against `/.well-known/jwks.json`, which is cached, so it is fast. Prefer it over `getUser()`, which calls the Auth server every time.
- **Projects without an asymmetric signing key (ECC or RSA)** fall back to calling the Auth server. Enable asymmetric JWT signing keys in the dashboard.
- **After verifying, read the role from `profiles`** (see the `function-auth-guard` skill). Never trust a role that comes from the request body.

## Free plan

> Sources: https://supabase.com/pricing · https://supabase.com/docs/guides/platform/upgrading · Retrieved 2026-12-14

- **Limits:**
  - 500 MB database,
  - 1 GB file storage,
  - 5 GB egress plus 5 GB cached egress,
  - 50,000 MAU,
  - shared CPU with 500 MB RAM,
  - **2 active projects**.
- **Free projects are paused after 1 week of inactivity.** Paused projects are not charged and can be restored from the dashboard. For a demo, open the app at least weekly, or plan for a restore.
