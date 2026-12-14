# Circlo build plan

Status after step 11 (2026-12-14): **design, database and tests only. No app screens or function code have been built yet.** The user said "don't build the app yet".

## What exists

| Area | Where | Tested by |
| --- | --- | --- |
| Database: all tables, RLS, RPCs, storage bucket | `supabase/migrations/` (5 files, run in name order) | `bash tests/db/run-db-tests.sh` (local Postgres + shim), `node --test tests/db/*.test.mjs` |
| Manual super-admin promotion | `supabase/manual/promote-super-admin.sql` | test section 1 (setup) and 3i |
| Browser auth layer (example) | `knowledge/supabase-auth-engineer/examples/auth-client.mjs` | `node --test knowledge/supabase-auth-engineer/examples/*.test.mjs` |
| Function guard and its real dependencies (example) | `knowledge/security-engineer/examples/auth-guard.mjs`, `knowledge/supabase-auth-engineer/examples/function-deps.mjs` | same |
| Auth screens spec | `docs/auth-screens-spec.md` | Reviewed by Sable, Wren, Kit and Vera |
| Decisions | `docs/decisions/0001`–`0013` accepted; `0014` proposed | – |

## Migrations (run each one, in this order, in the Supabase SQL Editor)

| # | File | Creates |
| --- | --- | --- |
| 1 | `20261214120000_auth_profiles_businesses.sql` | `businesses`, `business_contacts`, `profiles` (+ sign-up trigger, role guard), `audit_log`; helpers `my_business_id`, `is_super_admin`, `is_permanent_user`; RPCs `create_business`, `set_business_verification` |
| 2 | `20261214120100_listings_needs_moderation.sql` | `listings` (+ hazard prescreen and status trigger), `listing_photos`, `needs`, `listing_reports` (3 reports hide a listing); RPC `review_listing` |
| 3 | `20261214120200_messaging.sql` | `conversations`, `messages`, `conversation_reads`; RPCs `start_conversation` (20 new a day), `mark_conversation_read` |
| 4 | `20261214120300_storage_listing_photos.sql` | private bucket `listing-photos` (5 MB, JPEG, PNG, WebP) and its storage policies |
| 5 | `20261214120400_function_only_tables_rpcs.sql` | `ai_usage` + `bump_ai_usage`, `geocode_cache` + `cache_geocode`, `price_index` + `upsert_price_index`, `agent_proposals` + `create_agent_proposal`, `save_agent_proposal_result`, `approve_agent_proposal` (12 a month), `record_agent_commit`, `reject_agent_proposal`, `approvals_used_this_month` |

- **Run each file once.** A failure part-way leaves the earlier statements applied. Fix the cause, then run the rest by hand, or reset the database (Settings > Database) and start again.
- **After all five,** open Database > Advisors (Security) in the dashboard. Expect no errors. (The menu name is from the Supabase docs; it is unverified in the current dashboard.)
- **Never run `tests/db/*.sql` in the real project.** They create fake users and data.

## Price refresh (decision 0010 open point: the user's answer, step 11)

- **Until launch, the super admin triggers the daily price refresh from the Agents page.** The function calls `upsert_price_index(rows)` with the admin's own JWT; the RPC checks `is_super_admin()` and logs `refresh_prices` in `audit_log`.
- **The scheduled `refresh-prices` function stays disabled until this point is decided again.** It has no user JWT, and Circlo has no secret key (decision 0010).

## Manual steps for the user

Nothing below needs a secret in code, docs, prompts, Netlify or GitHub. The Google client secret and the SMTP password go **only** into the Supabase dashboard. Placeholders:

- `<project-ref>` is the Supabase project ID,
- `<site>` is the Netlify site name.

### A. Supabase project

1. **Create the project** (Free plan). Note `<project-ref>`.
2. **Settings > API Keys:**
   - Copy the **Project URL** and the **publishable key** (`sb_publishable_…`).
   - **Do not copy or create a secret key** for Circlo.
3. **Settings > JWT Keys:** make sure an **asymmetric signing key** (ECC/RSA) is active, so `getClaims` verifies tokens without calling the Auth server. (The menu name is unverified.)
4. **SQL Editor:** run the five migrations above, in order. Then run the Advisors check.

### B. Supabase Auth settings

1. **Authentication > Sign In / Providers > Email:**
   - Email provider **on**.
   - **Confirm email: on.**
   - **Secure password change:** on (optional).
2. **Authentication > Sign In / Providers (general):**
   - **Allow new users to sign up: on.**
   - **Allow anonymous sign-ins: off.**
   - **Allow manual linking: off.**
3. **Password rules (Attack Protection / Password settings):**
   - Minimum length **10**.
   - Required characters: **letters and digits** (recommended; see the decisions).
   - Leaked-password protection needs Pro, so leave it off.
4. **Authentication > URL Configuration:**
   - **Site URL:** `https://<site>.netlify.app`
   - **Redirect URLs** (add each one):
     - `https://<site>.netlify.app/auth/callback`
     - `https://<site>.netlify.app/auth/confirm`
     - `https://<site>.netlify.app/auth/update-password`
     - `http://localhost:8888/**` (for `netlify dev`; remove before a commercial launch)
5. **Authentication > Email Templates:**
   - **Confirm signup.** Replace the link with:
     `<a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email">Confirm your email</a>`
   - **Reset password.** Replace the link with:
     `<a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/auth/update-password">Reset your password</a>`
6. **Authentication > SMTP Settings (Emails):**
   - Before anyone outside the project team signs up with email, enable **custom SMTP** with a provider of your choice. Enter its host, port, user and password **here only**.
   - Then check **Rate Limits**: emails per hour (30 is the dashboard default with custom SMTP).
   - Without it, emails reach only team members, 2 an hour.
7. **Authentication > Sessions:** keep the access token (JWT) expiry at **3600 s**.
8. **Authentication > Sign In / Providers > Google:** see C.4.

### C. Google Cloud (for Continue with Google)

Google's documentation could not be opened from this session. These steps follow Supabase's Google guide, and Google's menu names are unverified.

1. **Open Google Cloud Console** and create a project (for example "Circlo").
2. **Google Auth Platform > Branding:**
   - App name "Circlo" and a support email.
   - Links to the privacy policy and terms (needed before you publish the app).
   - **Authorized domains:** `<site>.netlify.app` and `<project-ref>.supabase.co`. This is unverified; follow the console's prompts.
3. **Google Auth Platform > Audience:**
   - User type **External**.
   - While the app is in **Testing**, add the Google accounts allowed to sign in as test users.
   - **Publish** the app before opening sign-up to everyone.
4. **Google Auth Platform > Data Access:** add the scope **`openid`**. `userinfo.email` and `userinfo.profile` are there by default. Add nothing else.
5. **Google Auth Platform > Clients > Create client:**
   - **Application type:** Web application. **Name:** "Circlo web".
   - **Authorized JavaScript origins:**
     - `https://<site>.netlify.app`
     - `http://localhost:8888` (remove before production)
   - **Authorized redirect URIs:** `https://<project-ref>.supabase.co/auth/v1/callback`. Copy the exact value from Supabase's Google provider page.
   - **Create**, then copy the **Client ID** and the **Client Secret**.
6. **Supabase > Authentication > Sign In / Providers > Google:**
   - Enable it and paste the Client ID and the Client Secret.
   - **Save.** The secret now lives only in Supabase. Do not paste it anywhere else, and do not keep it in a file.

### D. Netlify environment variables (Site configuration > Environment variables)

| Variable | Value | Secret? |
| --- | --- | --- |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` | No |
| `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…` | No |
| `ANTHROPIC_API_KEY` | from the separate Anthropic workspace (about $10 a month spend limit), which the user creates | **Yes**, scope Functions |
| `GITHUB_TOKEN` | fine-grained token, this repo only, Contents read/write, which the user creates | **Yes**, scope Functions |
| `GITHUB_REPO` | `owner/repo` | No |
| `AGENTS_ENABLED` | `true` | No |

There is **no** Supabase secret-key variable (decision 0010). `function-deps.mjs` refuses to start if one exists.

### E. First super admin

1. **Sign up in the deployed app** (or locally) with the admin's email, and confirm it.
2. **Run `supabase/manual/promote-super-admin.sql`** in the SQL Editor with that email. It must say `UPDATE 1`.
3. **Sign out and in again.** The Agents link appears; the server checks the role on every request.

## Build waves (when the user says "build")

| Wave | In parallel | Needs |
| --- | --- | --- |
| 1 | `supabase-auth-engineer` (auth pages `/auth/confirm`, `/auth/callback`, `/auth/update-password`, sign-in sheet logic), `pwa-mobile-engineer` (app shell, routes, service worker excluding `/auth/*`), `netlify-engineer` (`netlify.toml`, env checks) | migrations applied; the auth screens spec |
| 2 | `ai-material-identification-engineer` (`identify-material`), `matching-pricing-engineer` (`match`), `api-integration-expert` (`geocode`, refresh via the Agents page), `agent-console-engineer` (agent functions + review queue page) | wave 1 guard and client |
| 3 (review) | `security-engineer` (every function, policy and header), Sable and Wren (every screen), `qa-engineer` (release gate, Playwright with Supabase Auth mocked) | waves 1 and 2 |
| 4 | `netlify-engineer`: one batched production deploy (15 credits) | release gate green |

## Open points

- **Decision 0014** (proposed) waits for the user.
- **`delete_my_account()` RPC:** delete the user's listings and anonymize their messages (docs/06).
- **Per-day listing limit for new accounts** (docs/06: 5 a day). It is not in the migrations yet.
- **The iPhone Home Screen app with Google sign-in** must be tested on a real device.
- **CLAUDE.md** still says 15 agents and 17 skills. Add the `supabase-auth-engineer` row (left for the user: CLAUDE.md is the project's instruction file).
