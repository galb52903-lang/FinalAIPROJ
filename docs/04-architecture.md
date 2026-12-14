# 4. Architecture: static Netlify site, Netlify Functions and Supabase

Circlo is a static PWA on Netlify. The browser talks to Supabase directly for normal data, protected by row level security. Netlify Functions are used only where a secret key or server-side check is needed. There are no other servers.

Retrieved 2026-12-14. Sources are listed at the end.

## Diagram

```
 Phone / browser (PWA + service worker)
   │  supabase-js with the PUBLISHABLE key + the user's session
   ├──────────────► Supabase
   │                 ├─ Auth (email + password, Google)
   │                 ├─ Postgres (all tables use row level security)
   │                 └─ Storage (private bucket: listing-photos)
   │
   │  fetch /api/* with the user's access token
   └──────────────► Netlify Functions ── verify token (getClaims) + role
                      ├─ identify-material ──► Claude API (ANTHROPIC_API_KEY)
                      ├─ match              (scores needs against listings)
                      ├─ geocode            ──► Open-Meteo Geocoding (cached)
                      ├─ refresh-prices     ──► BLS API (scheduled daily)
                      ├─ agents, agent-chat ──► Claude API (streaming)
                      ├─ agent-propose      (background, 15 min)
                      └─ agent-approve      ──► GitHub REST API (GITHUB_TOKEN)
                                                     │ commit on main
                                                     ▼
                                          Netlify builds and redeploys
```

## Platform limits that shape the design

| Limit | Value | Design consequence |
| --- | --- | --- |
| Synchronous function | 60 s | AI identification (one call, about 5 to 15 s) fits |
| Streaming function | 60 s, 20 MB response | Agent chat streams tokens and must finish within 60 s |
| Background function | 15 min; responds 202 at once; 256 KB request payload; retries after 1 min, then 2 min | Long agent jobs (code proposals) run here and write results to the database; the browser polls |
| Scheduled function | 30 s | Daily BLS price refresh fits easily (one small request) |
| Buffered request or response | 6 MB (about 4.5 MB of binary after base64) | Photos go to Supabase Storage, never through a function |
| Function memory | 1024 MB default | Enough |
| Env var values | Up to 5,000 characters; scope can be set to Functions only | Secrets are scoped to Functions |
| Netlify Free plan | 300 credits a month. Production deploy = 15 credits; compute = 10 credits per GB-hour; bandwidth = 20 credits per GB; web requests = 2 credits per 10k | About 20 production deploys a month if nothing else uses credits. **Every Approve in the Agent Console triggers a deploy**, so batch changes. |
| Netlify password protection | Basic site-wide password needs Pro or above. On credit-based plans it is replaced by project visibility settings. | Use Supabase login and a role check instead (see [05-agent-console-and-security](05-agent-console-and-security.md)) |
| Supabase Free plan | 500 MB database, 1 GB file storage, 5 GB egress, 50,000 monthly active users, two active free projects; **paused after 1 week of inactivity** | Keep photos small (≤ 1568 px JPEG). Restore the project from the dashboard if it pauses. |
| Open-Meteo free API | **Non-commercial use only**; under 10,000 calls a day, 5,000 an hour, 600 a minute; CC BY 4.0 attribution | Fine for a class or demo MVP. A commercial launch needs Open-Meteo's commercial plan (decision 0013). Cache results in the database. |
| BLS API | v1 without a key: 25 queries a day, 25 series per query, 10 years. v2 with a free key: 500 queries a day, 50 series, 20 years. Both: 50 requests per 10 s. v2 keys must be renewed yearly. | One scheduled query a day for all series fits v1. `BLS_API_KEY` is optional for the MVP: add it to use v2 extras (catalog titles, percent changes). Register a key before a commercial launch (decision 0013). |

## Data model (Supabase Postgres)

| Table | Key columns | Row level security (summary) |
| --- | --- | --- |
| `profiles` | id (= auth.users.id), display_name, role (`user` or `super_admin`), business_id | Created by a trigger on sign-up; read own row (super admin reads all); update `display_name` only. **Role and business can never be changed by the user** (no column grant + guard trigger) |
| `businesses` | id, name, city, zip, lat, lon, verification (`none`, `email`, `verified`), verified_at | Anyone can read; created only by `create_business()` (one per user, decision 0014 proposed); members update name, place; only `set_business_verification()` (super admin) changes verification |
| `business_contacts` | business_id, email, phone | Signed-in, non-anonymous users read; members update their own |
| `listings` | id, business_id, status (`draft`, `pending_review`, `published`, `rejected`, `sold`, `expired`), category, subtype, title, description, condition, quantity, unit, weight_lbs, price, price_unit, warm_material, ai_confidence, hazard_flag, not_hazardous_declared, lat, lon, pickup_from, expires_at | Anyone can read `published` listings; members manage their own business's listings; a trigger raises `hazard_flag` on prohibited keywords and turns a member's "publish" of a flagged or queued listing into `pending_review`; only `review_listing()` (super admin, logged) publishes or rejects from the queue |
| `listing_photos` | listing_id, storage_path, position | Follows the parent listing |
| `needs` | id, business_id, category, subtype, qty_min, qty_max, unit, max_distance_mi, budget, wanted_by | Read and write by own business only |
| `listing_reports` | listing_id, reporter_id, reason, note | Signed-in users report published listings (one each); three reports hide the listing; reporter and super admin read |
| `conversations` | id, listing_id, buyer_business_id, supplier_business_id | Only the two participating businesses; created only by `start_conversation()` (20 new a day) |
| `messages` | id, conversation_id, sender_id, body, created_at | Read and insert only by participants; `sender_id` is always the caller; no edit or delete |
| `conversation_reads` | conversation_id, user_id, last_read_at | Own rows; written by `mark_conversation_read()` |
| `ai_usage` | user_id, day, kind, count | Read own; written only through `bump_ai_usage(kind)` (decision 0010) |
| `geocode_cache` | query, lat, lon, label, fetched_at | Written through a narrow RPC; read by anyone |
| `price_index` | series_id, period, value, fetched_at | Written through a narrow RPC (see open point in decision 0010); read by anyone |
| `agent_proposals` | id, agent, status, diff, files, created_by, commit_sha | `super_admin` only; written through RPCs that check the role |
| `audit_log` | actor, action, target, at | Insert through an RPC; read by `super_admin` |

Supabase rules to follow, from its docs:

- Enable RLS on every table. With RLS on and no policies, the publishable key sees nothing.
- Write policies with `(select auth.uid())`. Put grants and RLS in the same migration.
- A `using (true)` policy for `anon` makes those rows public; use it only for published listings and public business fields.
- Contact details (email, phone) live in a separate table that only signed-in users can read.

**Function-only tables and the secret key (decision 0010).** `ai_usage`, `geocode_cache`, `price_index`, `agent_proposals` and `audit_log` are written by narrow `security definer` functions:

- `set search_path = ''`, `execute` revoked from `public` and `anon`, granted to `authenticated`,
- called with the user's own JWT, so no Supabase secret key exists in any function and there is no secret-key environment variable,
- each does one job, for example `bump_ai_usage(kind)` increments only the caller's own row.

A worked example with tests is in `knowledge/supabase-data-engineer/examples/0002_ai_usage_rpc.sql`.

## Login (Supabase Auth, step 11)

- **Methods.** Email and password (sign up, log in, forgot password, log out), plus **Continue with Google** (`signInWithOAuth`, provider `google`).
- **Browser client.** `createClient(SUPABASE_URL, publishable key, { auth: { flowType: 'pkce', detectSessionInUrl: true } })`. Never the secret key.
- **Email links** use `token_hash` links to `/auth/confirm` (verify on tap), so they work on any device.
- **Profiles.** A trigger creates a `profiles` row with role `user` at sign-up. The super admin is promoted by hand (`supabase/manual/promote-super-admin.sql`).
- **Functions.** Every function verifies the token with `getClaims` and reads the role from `profiles` with the user's own JWT.
- **Details.**
  - Design: `knowledge/supabase-auth-engineer/` and decision 0014 (proposed).
  - Screens: `docs/auth-screens-spec.md`.
  - Manual set-up: `docs/build-plan.md`.

## Photos (Supabase Storage)

- **Private bucket `listing-photos`.** Buckets are private by default. A public bucket would expose every file, drafts included, to anyone who has its path.
- **Upload policy.** Users may upload only to the folder `<business_id>/<listing_id>/`. Use `storage.foldername(name)` in the policy, as in Supabase's per-user folder example.
- **Display.** Photos are shown through **signed URLs** created for published listings. A signed URL skips the policy check, because Storage checked the policies when it created the URL. Because no function holds a secret key (decision 0010), the **browser** creates them: a storage select policy lets anyone read files in the folder of a *published* listing; drafts and pending listings stay private (decision 0014, proposed).
- **Resize first.** The browser resizes to at most 1568 px on the long edge before upload. That matches Claude's recommended size and protects the 1 GB free storage.

## Search, distance and matching

- **Geocoding.** A city or ZIP becomes lat/lon through `https://geocoding-api.open-meteo.com/v1/search?name=33139&count=1&countryCode=US`. This was tested on 2026-12-14: it returned Miami Beach, 25.79065, −80.13005, Miami-Dade County. Postal codes and names both work, and `count` can go up to 100. Results are cached in `geocode_cache`.
- **Search.** Postgres filters by category, status and a lat/lon bounding box. The exact haversine distance and the sort happen in the `match` function or in a SQL function. At MVP size (thousands of listings) no geo extension is needed.
- **Matching.** `POST /api/match` with a need returns the ranked listings and their reasons (see [01-use-case-and-scoring](01-use-case-and-scoring.md)).

## Messaging

Messaging uses polling for the MVP: the browser refetches the open conversation every 10 s while it is visible, and the unread count every 60 s. That is simple and stays within free limits. Supabase Realtime (Postgres changes) can replace polling later without changing the tables.

## Payments (later phase): Stripe Connect

Stripe Connect is built for marketplaces: it collects payments and pays a portion out to sellers. The likely setup:

- Suppliers onboard as connected accounts through Stripe-hosted onboarding, so **Stripe collects verification (KYC) information**, not Circlo.
- Checkout uses a **destination charge**: `payment_intent_data[transfer_data][destination]` is the supplier's account, and `payment_intent_data[application_fee_amount]` is Circlo's commission.
- This needs one more function, `create-checkout`, and a `stripe-webhook` function with `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in environment variables.
- It is **not in the MVP**. The `listings.price` and `orders` design should leave room for it.

## Folder layout

```
public/                 static PWA (index.html, app JS/CSS, manifest, sw.js, icons)
public/_headers         CSP and security headers for static files
netlify/functions/      identify-material, match, geocode, refresh-prices,
                        agents, agent-chat, agent-propose (background), agent-approve
netlify/functions/_lib/ auth (token + role check), rate-limit, claude, github, supabase,
                        models.mjs (model alias → API ID map)
netlify/functions/_generated/  agents.json, built from .claude/agents/*.md at build time
supabase/migrations/    SQL: tables, RLS policies, RPCs, storage bucket and policies (5 files, step 11)
supabase/manual/        promote-super-admin.sql
data/warm-v16.json      WARM factors used for CO2e
data/bls-series.json    material category → PPI series mapping
data/match-weights.json match score weights (see 01-use-case-and-scoring)
tests/                  unit, contract (recorded fixtures), e2e (Playwright); tests/db/ RLS and RPC tests
netlify.toml            build, functions, schedule (no headers)
```

## Headers, generated files and config: where they live

| Item | Location | Why |
| --- | --- | --- |
| CSP and security headers for static files | `public/_headers` | Netlify applies it to files in the publish directory. It is human-reviewed: agents cannot edit it (decision 0007). |
| Headers for API responses | Each function sets its own (`content-type`, `cache-control: no-store`) | `_headers` does not apply to function responses. |
| `agents.json` (built from `.claude/agents/*.md`) | `netlify/functions/_generated/` | Files in `public/` can be downloaded by anyone. The `agents` function reads this file and serves it to super admins only. |
| Model alias to API ID map | `netlify/functions/_lib/models.mjs` | Agents may edit `data/*.json` (decision 0007). A bad model ID there would break every agent call, so the map stays in code that only a human changes. |

`netlify.toml` holds the build command, function settings and the schedule. It does **not** hold headers.

## Sources

- Netlify, Functions configuration and limits: https://docs.netlify.com/build/functions/configuration/
- Netlify, Functions API (streaming): https://docs.netlify.com/build/functions/api/
- Netlify, Background Functions: https://docs.netlify.com/build/functions/background-functions/
- Netlify, Environment variables: https://docs.netlify.com/build/environment-variables/overview/
- Netlify, Netlify Blobs: https://docs.netlify.com/build/data-and-storage/netlify-blobs/
- Netlify, Password Protection: https://docs.netlify.com/manage/security/secure-access-to-sites/password-protection/
- Netlify pricing: https://www.netlify.com/pricing/
- Supabase, Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase, Storage access control: https://supabase.com/docs/guides/storage/security/access-control
- Supabase, API keys: https://supabase.com/docs/guides/api/api-keys
- Supabase, `getClaims`: https://supabase.com/docs/reference/javascript/auth-getclaims
- Supabase Auth, passwords: https://supabase.com/docs/guides/auth/passwords (2026-12-14)
- Supabase Auth, Login with Google: https://supabase.com/docs/guides/auth/social-login/auth-google (2026-12-14)
- Supabase Auth, redirect URLs: https://supabase.com/docs/guides/auth/redirect-urls (2026-12-14)
- Supabase Auth, managing user data: https://supabase.com/docs/guides/auth/managing-user-data (2026-12-14)
- Supabase pricing: https://supabase.com/pricing
- Open-Meteo Geocoding API: https://open-meteo.com/en/docs/geocoding-api
- Open-Meteo terms: https://open-meteo.com/en/terms
- BLS API FAQs: https://www.bls.gov/developers/api_faqs.htm
- Stripe Connect: https://docs.stripe.com/connect
- Stripe destination charges: https://docs.stripe.com/connect/destination-charges
