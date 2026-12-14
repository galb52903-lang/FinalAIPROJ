# Circlo build plan: files, owners, contracts (step 12)

Owner: software-architect (Theo). Status: plan for the build, 2026-12-14; **updated after waves 1-2 to match what was built** (wave 3 review, §9). Follows decisions 0001-0014; two proposed records: [0015](decisions/0015-build-time-config-and-headers.md) (build-time config and headers) and [0016](decisions/0016-agents-cannot-write-generated-or-vendored-public-files.md) (more paths denied to agents, and the accepted residual risk of `public/js/**` changes).
**Rule: you write only the files your name is on.** Need a change in someone else's file? List it under Handoffs. Names below match the five migrations exactly.

## 1. Request paths and key choices

- **Routing.** Single-page app with **history routes** (not hash): email links (`/auth/confirm`) and Google (`/auth/callback`) need real paths. Netlify serves `/index.html` for unknown paths; real files win (a non-forced rewrite).
- **API paths.** Redirects in `netlify.toml`, in this order. No `config.path` in functions.
  1. `/api/agent-propose` → `/.netlify/functions/agent-propose-background` (200). Background functions need the `-background` suffix.
  2. `/api/*` → `/.netlify/functions/:splat` (200).
  3. `/*` → `/index.html` (200).
  - As built, `match.mjs` also exports `config = { path: '/api/match' }`. This breaks the rule above; see §9.
- **Browser config (proposed 0015).** `scripts/build.mjs` writes `public/config.js` from Netlify env at build time: `export const SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `BUILD_ID`. Gitignored, never hard-coded, precached by the service worker so the app boots offline. The build fails if the key does not start with `sb_publishable_` or any `SUPABASE_SECRET*`/`SERVICE_ROLE` variable exists.
- **Headers (proposed 0015).** Vera owns `scripts/_headers.template` with `__SUPABASE_ORIGIN__`. The build writes `public/_headers` (gitignored) with the exact project origin, so the CSP never needs `*.supabase.co`. Agents cannot edit `scripts/**` (decision 0007).
- **supabase-js** is vendored as one ESM file, `public/vendor/supabase-js.mjs`, pinned, built by `scripts/vendor-supabase.mjs` (esbuild), committed. No CDN, so CSP stays `script-src 'self'`.
- **Functions** use `@supabase/supabase-js` and `@anthropic-ai/sdk` from `package.json`. Each request gets its own Supabase client with the publishable key and the caller's JWT (decision 0010).
- **Photos reach Claude as base64.** `identify-material` reads each photo from Storage with the caller's JWT (RLS), checks its size and file signature, and sends the bytes as base64. It does not send signed URLs, so Claude never fetches a URL and the function sees exactly what it sends. Photos are at most 1568 px JPEG and 3 per call, well under the 6 MB limit, because the function's own request body is only paths (≤ 4 KB).
- **Shared math is duplicated on purpose.** `public/` is agent-editable (0007), so function code never imports from `public/`. Milo keeps `public/js/lib/insight.js` and `netlify/functions/_lib/scoring.mjs` in sync with a test, like the prescreen sync test.

## 2. Files and owners

Agent keys: Kit = supabase-auth-engineer, Nico = pwa-mobile-engineer, Juno = netlify-engineer, Sable = ui-designer, Wren = ux-designer, Dana = supabase-data-engineer, Iris = ai-material-identification-engineer, Milo = matching-pricing-engineer, Remy = api-integration-expert, Quinn = agent-console-engineer, Ruth = trust-safety-expert, Tess = qa-engineer, Vera = security-engineer. "gen" = generated at build, gitignored.

| File | Owner |
| --- | --- |
| `netlify.toml`, `package.json`, `package-lock.json`, `.gitignore`, `.nvmrc`, `.env.example` (names only, no values), `README.md` | Juno |
| `scripts/build.mjs` (config.js, _headers from template, copies `data/warm-v16.json`, `data/bls-series.json` → `public/data/`, runs build-agents) | Juno |
| `scripts/build-agents.mjs` → `netlify/functions/_generated/{agents, agent-prompts}.json` (gen) | Quinn |
| `scripts/vendor-supabase.mjs`, `public/vendor/supabase-js.mjs`, `public/vendor/README.md` (version + sha256) | Kit |
| `scripts/_headers.template` | Vera |
| `public/config.js`, `public/_headers`, `public/data/{warm-v16, bls-series, match-weights}.json` | gen (by `scripts/build.mjs`) |
| `public/index.html`, `public/offline.html`, `public/manifest.webmanifest`, `public/sw.js`, `public/icons/{icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon-180.png, favicon.svg}` | Nico |
| `public/js/app.js` (shell: header, tab bar, footer links incl. How it works and Resources, offline banner, unread badge), `public/js/router.js`, `public/js/routes.js`, `public/js/lib/camera.js`, `public/js/lib/install.js`, `public/css/shell.css` | Nico |
| `public/css/tokens.css`, `base.css`, `components.css`, `glass.css`, `public/js/ui/components.js` | Sable |
| `public/js/supabase.js`, `public/js/auth.js`, `public/js/api.js`, `public/js/lib/supabase-options.js` (pure client options, testable without `/config.js`), `public/js/lib/auth-ui.js` (auth page helpers) | Kit |
| `public/js/pages/{sign-in-sheet, auth-confirm, auth-callback, auth-update-password, business}.js`, `public/css/pages/auth.css` | Kit |
| `public/js/data/{listings, needs, messages, business}.js` | Dana |
| `public/js/pages/{browse, listing, sell, my-listings, needs, need-matches, messages, conversation, account, how-it-works, resources, not-found}.js`, `public/js/ui/format.js`, `public/js/ui/marketplace.js` (shared marketplace DOM helpers), `public/css/pages/marketplace.css` | Wren |
| `public/js/lib/photos.js`, `public/js/lib/identify.js` | Iris |
| `public/js/lib/insight.js` | Milo |
| `public/js/lib/geocode.js` | Remy |
| `public/js/lib/prescreen.js`, `public/js/lib/report.js`, `public/js/data/review.js`, `public/js/pages/{review, policy}.js`, `public/css/pages/review.css` | Ruth |
| `public/js/pages/agents.js`, `public/js/agents/{sse, chat, proposals, diff-view}.js`, `public/css/pages/agents.css` | Quinn |
| `netlify/functions/_lib/http.mjs` | Juno |
| `netlify/functions/_lib/guard.mjs`, `_lib/supabase.mjs` | Kit |
| `netlify/functions/identify-material.mjs`, `_lib/identify-schema.mjs`, `_lib/identify-prompt.mjs` | Iris |
| `netlify/functions/match.mjs`, `_lib/scoring.mjs`; `data/match-weights.json` (exists) | Milo |
| `netlify/functions/geocode.mjs`, `refresh-prices.mjs`, `_lib/open-meteo.mjs`, `_lib/bls.mjs`; `data/warm-v16.json`, `data/bls-series.json` | Remy |
| `netlify/functions/agents.mjs`, `agent-chat.mjs`, `agent-propose-background.mjs`, `agent-approve.mjs`, `_lib/{claude, models, agents-loader, allowlist, github, diff}.mjs` (`diff.mjs`: the server computes the unified diff from main and the proposed files; the model never writes it) | Quinn |
| New migrations `20261214130000_delete_my_account.sql`, `20261214130100_new_account_listing_limit.sql`, `20261215120000_ai_hazard_flag.sql`, `20261215120100_review_fixes.sql`, `20261215120200_prescreen_unicode_whitespace.sql`; `supabase/seed.sql`, `tests/db/**` | Dana |
| `tests/helpers/{fake-supabase, fake-request, fake-ui}.mjs` | Kit (wave 1; others import, never edit) |
| `tests/functions/agent-fakes.mjs` | Quinn |
| `tests/pwa/{pwa-check, static-server}.mjs` | Nico |
| `tests/fixtures/{open-meteo, bls}/*.json` (recorded responses, dated) | Remy |
| `tests/unit/<module>.test.mjs`, `tests/functions/<function>.test.mjs` | the owner of the module or function under test |
| `tests/unit/headers.test.mjs` | Vera |
| `tests/e2e/**` (incl. `tests/e2e/playwright.config.mjs`, `serve.mjs`, `mocks/`, `specs/`) | Tess |
| `docs/architecture-plan.md`, `docs/decisions/0015-*.md`, `docs/decisions/0016-*.md` | Theo |

Not touched in step 12: `.claude/**`, `CLAUDE.md`, `knowledge/**`, the five original migrations (later changes are new migrations that `create or replace`).

**Checked in wave 3 (2026-12-14):** every file under `public/`, `netlify/functions/`, `scripts/`, `supabase/` and `tests/` has exactly one row above. There are no unowned files and no file with two owners.

## 3. Browser routes (`public/js/routes.js`)

Each entry: `{ path, load: () => import('./pages/x.js'), auth: 'none' | 'user' | 'business' | 'super_admin', title }`. `business` means signed in with `profiles.business_id`; if it is missing the router sends the user to `/business?next=…`.

| Path | Page | Auth |
| --- | --- | --- |
| `/` | browse | none (decision 0003) |
| `/listing/:id` | listing | none |
| `/sell`, `/sell/:id` (edit draft) | sell | business |
| `/my-listings` | my-listings | business |
| `/needs`, `/needs/:id` | needs, need-matches | business |
| `/messages`, `/messages/:id` | messages, conversation | business |
| `/business` | business (create or edit, contacts) | user |
| `/account` | account (profile, log out on this device, delete my account) | user |
| `/review` | review | super_admin |
| `/agents` | agents (+ Refresh prices, approvals counter) | super_admin |
| `/how-it-works`, `/resources`, `/policy` | how-it-works, resources, policy | none |
| `/auth/confirm`, `/auth/callback`, `/auth/update-password` | Kit's auth pages | none |
| anything else | not-found | none |

The sign-in sheet is a modal, not a route (auth screens spec). The client-side `auth` check is UX only; RLS and the function guard enforce access.

## 4. Browser module interfaces (exact exports)

- **Page module (every `pages/*.js` except sign-in-sheet):** `export default async function render(root, { params, query, session, profile })`. Returns an optional cleanup function; the router calls it on leave (stops polling).
- **`router.js` (Nico):**
  - `startRouter({ root, routes })`
  - `navigate(path, { replace = false } = {})`
  - `currentRoute() → { path, params, query }`
  - `setTitle(text)`
  - It intercepts clicks on same-origin `<a href="/…">`.
- **`supabase.js` (Kit):** `getClient()`: a singleton built from `/config.js` with `{ auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true } }`.
- **`auth.js` (Kit):**
  - `signUp({email, password, displayName})`, `signIn({email, password})`, `signInWithGoogle(next)`, `sendPasswordReset(email)`, `updatePassword(pw)`, `signOut()`, `confirmFromEmailLink(href)`. Each returns `{ ok, field?, message?, … }`, as in `knowledge/supabase-auth-engineer/examples/auth-client.mjs`.
  - `getSession()`
  - `getProfile({ refresh = false } = {}) → {id, display_name, role, business_id} | null`
  - `onAuthChange(cb) → unsubscribe`
  - `accessToken({ minTtlSeconds = 60 }) → string | null`: refreshes if it would expire sooner.
  - `isSuperAdmin(profile)`
- **`pages/sign-in-sheet.js` (Kit):** `openSignInSheet({ mode = 'login', next, reason }) → Promise<boolean>`.
- **`api.js` (Kit):**
  - `apiFetch(path, { method = 'POST', body, signal, minTtlSeconds = 60 }) → Promise<json>`. It adds `Authorization: Bearer`.
  - `class ApiError extends Error { status; code; body }`. Thrown for non-2xx and for offline (`code: 'offline'`).
- **`ui/components.js` (Sable).** All helpers build DOM with `textContent`. **No `innerHTML` with data anywhere in the app.**
  - `h(tag, attrs, ...children)`, `clear(el)`
  - `button({ label, variant = 'primary'|'secondary'|'plain'|'destructive', onClick, type, disabled })`
  - `field({ id, label, type, value, required, hint, error, attrs })`, `select({ id, label, options, value })`
  - `openSheet({ title, content, onClose }) → { close }`, `showToast(message, { tone = 'info'|'success'|'error' })`
  - `emptyState({ title, body, action })`, `spinner(label)`, `badge(text, tone)`, `card({ media, title, meta, href })`
- **`ui/format.js` (Wren):** `money(n, unit)`, `qty(n, unit)`, `miles(n)`, `relativeTime(date)`, `co2e(t)`.
- **`data/*.js` (Dana).** Every function returns data or throws an `Error` with `.code` (the Postgres code).
  - **`listings.js`**:
    - `searchListings({ category, q, near: {lat, lon}, radiusMi, limit = 50 })`: published only, bounding-box filter, rows include `business: {name, city, verification}` and `photos`.
    - `getListing(id)`, `photoUrls(paths, expiresIn = 3600)` (createSignedUrls).
    - `createDraftListing()` creates a placeholder draft (category `other`, title `Untitled draft`, quantity 1, unit `each`) for the business and returns its id, so photos have a folder.
    - `updateListing(id, patch)`, `publishListing(id) → 'published' | 'pending_review'`, `myListings()`, `deleteListing(id)`, `addPhotoRows(listingId, paths)`.
  - **`needs.js`**: `listMyNeeds()`, `getNeed(id)`, `createNeed(f)`, `updateNeed(id, patch)`, `deleteNeed(id)`.
  - **`messages.js`**: `startConversation(listingId)` (rpc `start_conversation`), `listConversations()` (with `unread`), `getMessages(id, { afterId })`, `sendMessage(id, body)`, `markRead(id)` (rpc `mark_conversation_read`), `unreadCount()`.
  - **`business.js`**: `createBusiness({name, city, zip, email, phone})` (rpc `create_business`), `getMyBusiness()`, `updateMyBusiness(patch)`, `getContacts(businessId)`.
- **`lib/photos.js` (Iris):** `resizeImage(file, { maxEdge = 1568, quality = 0.85 }) → Blob` (JPEG); `uploadListingPhotos({ businessId, listingId, files }) → { paths }` (`upsert: false`, new UUID names, then `addPhotoRows`).
- **`lib/identify.js` (Iris):** `identifyMaterial({ listingId, photoPaths, note }) → { status: 'ok', draft, reviewStatus, lowConfidence } | { status: 'rate_limited' | 'unavailable' | 'error', message }`.
- **`lib/insight.js` (Milo):**
  - `haversineMiles(a, b)`, `boundingBox({lat, lon}, miles)`
  - `loadInsightData()`: `/data/warm-v16.json`, `/data/bls-series.json` and `price_index` rows.
  - `priceInsight(listing, data) → { label: 'below'|'typical'|'above'|null, ppiChangePct }`
  - `co2eAvoided(listing, data) → metric tons | null`
- **`lib/geocode.js` (Remy):** `resolvePlace(query) → {lat, lon, label} | null`. It reads `geocode_cache` first; then calls `/api/geocode` if signed in, otherwise throws `Error('sign_in_required')`. Also `currentPosition() → {lat, lon} | null`.
- **`lib/camera.js` (Nico):** `pickPhotos({ max = 3, capture = true }) → File[]`. **`lib/install.js`:** `initInstallPrompt()`.
- **`lib/prescreen.js` (Ruth):** `prescreen(text) → boolean`, the same list as the SQL. **`lib/report.js`:** `openReportSheet(listingId)`.
- **`agents/sse.js` (Quinn):** `streamChat({ agent, messages, signal, onText }) → { stop_reason }`.

**As built (wave 3 check).** Every planned export above exists. Modules may export more: helpers, constants, and `make*` factories for tests. The extra exports other modules rely on:

- `api.js`: `apiFetch(..., { raw: true })` returns the `Response`, used for the chat stream.
- `data/listings.js`: also `removeListingFiles`, `flagListingHazard`, `myReviewNotes` (rpc `my_listing_review_notes`).
- `data/business.js`: also `deleteMyAccount()`. It removes the photo files first, then calls rpc `delete_my_account`, then signs out.
- `lib/insight.js`: also `matchScore` and `rankMatches`, kept identical to `_lib/scoring.mjs`.
- `ui/marketplace.js` (Wren): `listingCard`, `insightBlock`, `openNeedSheet`, `failureView`, `requireSignIn`, `loadPlace`/`savePlace`.

The wave 3 import check (§9) resolves all 176 static and dynamic imports in `public/js/**` and checks each named export.

## 5. Function contracts

**Common to all functions:**

- **The guard runs first.** `const g = await guard(req, opts); if (g.error) return g.error;` then `g.user = {id, role}` and `g.supabase` (the user-JWT client).
- **Bodies.** JSON in and out, `cache-control: no-store`, request body at most 64 KB unless stated.
- **Errors:** `{ "error": code, "message": text }`.

| Code | Status |
| --- | --- |
| `bad_request` | 400 |
| `unauthenticated` | 401 |
| `forbidden` | 403 |
| `not_found` | 404 |
| `method_not_allowed` | 405 |
| `conflict` | 409 |
| `rate_limited` | 429 |
| `upstream_error` | 502 |
| `unavailable` | 503 (also `AGENTS_ENABLED=false`) |
| `internal_error` | 500 (unexpected; logged without the body) |

Specific codes keep these statuses: `ai_unavailable` (503), `needs_location` (400), `path_not_allowed` (400), `main_moved` and `not_committed` (409).

**`_lib/http.mjs` (Juno)** exports:

- `json(status, body)`, `error(status, code, message)`, `readJson(req, { maxBytes })`, `requireMethod(req, 'POST')`.
- `pgError(err)`, which maps Postgres codes: 42501→403, 28000→401, 54000→429, P0002→409, 22023→400, other→500.

**`_lib/guard.mjs` (Kit):**

- `guard(req, { role = 'user' | 'super_admin', usage, limit, agent })`. It wraps `makeGuard` from `knowledge/security-engineer/examples/auth-guard.mjs` with real deps from `_lib/supabase.mjs` and returns the error shape above.
- `makeGuard(deps)` stays exported for tests.

| Method + path | Function (owner) | Role, limit | Request → 200 response | Extra errors |
| --- | --- | --- | --- | --- |
| POST `/api/identify-material` | identify-material.mjs (Iris), sync 60 s | user with a business (403 `forbidden` without one); `bump_ai_usage('identify')`, 10 a day, 30 if verified (0006), charged only after the request and photos pass validation | `{listing_id, photo_paths[1..3], note?≤500}`, body ≤ 4 KB → `{draft:{title, category, subtype, description, condition, estimated_quantity, quantity_unit, estimated_weight_lbs, hazard_flag, warm_material, questions[], uncertain_fields[]}, status:'draft'\|'pending_review', lowConfidence}`. Photos are read from Storage with the user's JWT and sent to Claude as base64 (§1). **The hazard flag is set on the server:** if Claude says `hazard_flag`, the function calls rpc `flag_listing_hazard(p_listing_id, p_reason)` before it answers. This **fails closed**: if the RPC fails, the call returns an error, not a draft. `hazard_reason` is never returned. **No 10-minute result cache** (no table for it): each call is charged. | 403 paths not under `<my_business_id>/<listing_id>/` or not your listing; 404 photo missing; 400 photo too large or not JPEG/PNG/WebP; 429 `rate_limited`; 503 `ai_unavailable` |
| POST `/api/match` | match.mjs (Milo), sync | user with a business; no counter (reads only, ≤ 500 rows) | `{need_id, limit?≤50}` → `{need_id, origin:{lat,lon}, results:[{listing_id, title, category, subtype, quantity, unit, price, price_unit, distance_mi, score(0-100), reasons[], price_insight:{label, ppi_change_pct}, co2e_avoided_t}]}` | 400 `needs_location` (business has no lat/lon); 404 need not found (RLS) |
| POST `/api/geocode` | geocode.mjs (Remy), sync | signed-in permanent user (the `cache_geocode` rule) | `{query 2..100}` → `{query, lat, lon, label, cached}`. Cache first, then Open-Meteo, then rpc `cache_geocode`. | 404 no match; 502 Open-Meteo |
| POST `/api/refresh-prices` | refresh-prices.mjs (Remy), sync; **no schedule** (0014 §8) | super_admin | `{}` → `{rows_upserted, series_count, fetched_at}` through rpc `upsert_price_index` (≤ 500 rows) | 429 if the latest `price_index.fetched_at` is under 12 h old (BLS v1: 25 a day); 502 BLS |
| GET `/api/agents` | agents.mjs (Quinn) | super_admin, agent switch | → `{agents:[{name, display_name, model_alias, model_id, description, personality, knowledge_files[]}], approvals_used, approvals_limit:12}` | 503 |
| POST `/api/agent-chat` | agent-chat.mjs (Quinn), streaming 60 s | super_admin, agent switch; `bump_ai_usage('agent_chat')` 50 a day (0012) | `{agent, messages:[{role:'user'\|'assistant', content}] ≤ 40, ≤ 100 KB}` → `text/event-stream`: `event: text` `{text}`, `event: done` `{stop_reason}`, `event: error` `{error, message}` | 404 unknown agent; errors before the stream starts are JSON |
| POST `/api/agent-propose` | agent-propose-background.mjs (Quinn), background 15 min | super_admin, agent switch; `bump_ai_usage('agent_propose')` 10 a day + `create_agent_proposal` limit | The browser first calls rpc `create_agent_proposal(p_agent, p_request)` → id, then POSTs `{proposal_id}` → **202, no body**. The function runs `save_agent_proposal_result(id,'running')`, then `'ready'` with `diff` and `files[{path, content}]` (≤ 10 files, allow-list checked), or `'failed'` with `error`. The browser polls `agent_proposals` every 5 s for up to 16 min. | Errors land in the row (`failed`), never in the response |
| POST `/api/agent-approve` | agent-approve.mjs (Quinn), sync | super_admin, agent switch; 12 a month (rpc) | `{proposal_id}` → rpc `approve_agent_proposal` → files → allow-list check again → one Git Data API commit on `GITHUB_REPO` main (no force) → rpc `record_agent_commit` → `{proposal_id, commit_sha, approvals_used}` | 429 monthly limit; 409 `conflict` (not ready), `main_moved` (GitHub 422) or `not_committed` (row already `approved` after a failed commit: Reject and propose again); 400 `path_not_allowed`; 502 GitHub; 503 GitHub not configured. A `committed` row returns 200 with `already: true` (idempotent). |

**Reject goes straight to the database:** the browser calls rpc `reject_agent_proposal`. So does the approvals counter: rpc `approvals_used_this_month`.

**Background token:** before `agent-propose` the browser calls `accessToken({ minTtlSeconds: 1200 })`, so the JWT outlives the 15-minute run (JWT expiry is 3600 s).

**Agent files at runtime:** `netlify.toml` sets `included_files = [".claude/agents/**", "knowledge/**"]` for the agent functions (exact syntax: Juno to verify).

## 6. Data access: direct (RLS) or through a function

| Through the browser with supabase-js (RLS) | Through a function (secret or server check) |
| --- | --- |
| Read published listings, photos (signed URLs), businesses; contacts when signed in; own listings and needs (CRUD); `create_business`; storage upload; `start_conversation`, messages read and insert, `mark_conversation_read`; `listing_reports` insert; `geocode_cache` and `price_index` reads; review queue reads and `review_listing` (super admin); `agent_proposals` reads, `create_agent_proposal`, `reject_agent_proposal`, `approvals_used_this_month` | identify-material (Claude key); agent-chat, agent-propose (Claude key); agent-approve (GitHub token); agents (agent files kept out of `public/`); geocode (writes the cache, keeps Open-Meteo calls server-side); refresh-prices (BLS key optional); match (heavier read + scoring, one contract) |

Also through the browser: rpc `delete_my_account`, rpc `my_listing_review_notes`, and the storage removal of your own photos. Only `identify-material` calls rpc `flag_listing_hazard`. The browser may call it too (`data/listings.js`), but it can only make its own listing stricter.

### Database additions built in step 12 (Dana; all `security definer`, `search_path = ''`, execute for `authenticated` only, the user's JWT, no secret key)

| Migration | What it adds | Rules |
| --- | --- | --- |
| `20261215120000_ai_hazard_flag.sql` | `flag_listing_hazard(p_listing_id uuid, p_reason text default null) returns void` | See Vera's rules below the table |
| `20261214130000_delete_my_account.sql` | `delete_my_account() returns jsonb` (docs/06) | Refuses anonymous users (28000) and super admins (42501). Refuses with 55000 `storage_files_remain` while photo files remain, so the browser removes files first. In one transaction it anonymizes the user's messages (`[message removed]`), deletes their listings (or the whole business if they are its only member), writes `audit_log` (counts only) and deletes the `auth.users` row. Deleting `auth.users` from SQL is unverified in the official docs (noted in the migration). The browser then signs out. |
| `20261215120100_review_fixes.sql` | `my_listing_review_notes() returns table (listing_id, decision, note, decided_at)` | The supplier reads the latest reviewer decision and note for their own business's listings. `audit_log` itself stays super-admin only. |
| `20261215120100_review_fixes.sql` | Report limits: trigger `listing_reports_before_insert` | No reports on your own business's listings (42501 `report_own_listing`). At most **10 reports a day per user** (54000 `report_limit_daily`). Existing rules stay: one report per user per listing; three reports hide a listing for review. |
| `20261214130100_new_account_listing_limit.sql` | Trigger `listings_limit_new_accounts` (security invoker) | At most **5 new listings a day** for accounts under 7 days old whose business is not `verified`. Drafts count, so this also bounds AI drafts (54000 `listing_limit_new_account`). |
| `20261215120100`, `20261215120200` | `listing_text_needs_review` replaced | The prescreen collapses whitespace, including an explicit list of Unicode spaces, before matching. The keyword list is unchanged and still kept in sync with `public/js/lib/prescreen.js` by a test. |

**`flag_listing_hazard` rules (Vera's review):**

- It is the only way the AI hazard result reaches a listing. Members have no column grant on `hazard_flag`, and the draft must exist before the photos upload.
- It requires a permanent user (28000).
- The caller's business must own the listing. A missing id and someone else's id both give 42501, so ids cannot be probed.
- Ownership check and update happen in one statement.
- It only **raises** the flag and never clears it. Only `published` moves, to `pending_review`; every other status is kept.
- It writes at most **one** `audit_log` row per listing (action `ai_hazard`, `detail.reason` trimmed to 500 characters), so repeated calls cannot flood the log. The review page reads the reason there; it never goes to the supplier.

## 7. Waves

| Wave | In parallel | Inputs |
| --- | --- | --- |
| 1 Foundation | Juno (package.json, netlify.toml, build.mjs, _lib/http.mjs, README skeleton); Kit (vendor supabase-js, supabase/auth/api.js, guard + supabase libs, auth pages, business page, test helpers); Nico (shell, router, routes, sw, manifest, icons, camera, install); Sable (CSS + components.js); Dana (hazard-flag migration + tests, seed, `js/data/*`); Vera (`_headers.template`, headers test) | this plan, migrations, auth screens spec, decisions |
| 2 Features | Iris (identify function + photos/identify libs); Milo (match + scoring + insight); Remy (geocode, refresh-prices, data json, geocode.js); Quinn (agent functions, build-agents, Agents page); Ruth (review page, policy page, prescreen.js, report.js); Wren (all marketplace pages, How it works, Resources); Tess (e2e scaffold + mocks against these contracts) | wave 1 files; section 4 and 5 contracts |
| 3 Review | Vera (every function, the RPC, headers, CSP); Sable + Wren (every screen); Tess (release gate: `npm test`, Playwright phone + desktop, axe); Theo (consistency) | waves 1-2 |
| 4 Deploy | Juno: one batched production deploy (15 credits) | green gate, the user's manual steps done |

**The service worker never caches** `/api/*`, `*.supabase.co`, `/auth/*` or `/config.js` across builds (key the cache by `BUILD_ID`). Navigations are network-first, then the cached `/index.html`, then `/offline.html`.

## 8. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Approve counted, but the GitHub commit fails (the row stays `approved`) | The UI shows "Not committed" and offers Reject. The proposal is not retried automatically. Follow-up: a `retry` path (decision below) |
| An agent edits `public/js/**` that runs with the admin's session | Approve shows the full diff; CSP has no external script hosts; function code and `sw.js` stay human-only (0007, 0011) |
| `/api/match` and `/api/geocode` have no daily counter | Signed-in only; geocode cache first; Open-Meteo allows 600 a minute. Add an `ai_usage` kind later if abused |
| Anonymous visitors cannot geocode a new ZIP | Device location, or ZIPs already in `geocode_cache`; Dana seeds the demo area's ZIPs |
| A placeholder draft fails the "≥ 3 chars title" check | The placeholder title is `Untitled draft`; the sell page replaces it before publish |
| Two experts edit one file | The ownership table above; the reviewer rejects edits outside it |
| An AI hazard verdict is lost (the RPC fails after Claude answers) | `identify-material` fails closed: no draft is returned without the flag |
| Every identify call is charged, even a repeat | The daily cap (0006) bounds it; the 10-minute cache was dropped, because no table holds it |
| Agents edit generated, vendored, control or locally-run files | Proposed 0016; Quinn is implementing the full deny list in `_lib/allowlist.mjs` |
| An approved `public/js/**` change runs with the admin's session (residual, accepted in 0016) | Stored diff must match the committed files; bidi and invisible-character check; 12 approvals a month; CSP |

## 9. Wave 3 consistency review (2026-12-14)

- **Ownership:** every built file is in §2. The new files are recorded there (`ui/marketplace.js`, `pages/account.js`, `lib/supabase-options.js`, `lib/auth-ui.js`, `css/shell.css`, `_lib/diff.mjs`, test helpers, fixtures).
- **Imports.** A script resolves every static and dynamic import in `public/js/**` (48 files, 176 imports) and checks each named and default export.
  - **3 failures, all in `public/js/lib/geocode.js`.** `import('./supabase.js')`, `import('./auth.js')` and `import('./api.js')` resolve to `public/js/lib/…`, which do not exist; they must be `../supabase.js`, `../auth.js` and `../api.js`.
  - **Effect:** the cache read fails silently, then `resolvePlace` rejects, so every ZIP or city search fails in the real app.
  - **Why the tests missed it:** the unit tests inject `deps`, so they pass.
- **Function contracts:** the request and response shapes match §5. The match results fields match what `need-matches.js` reads.
- **Deviations to fix:**
  - `match.mjs` has `config.path` (§1).
  - `identify-material`, `match`, `geocode` and `refresh-prices` check the method before the guard. Every other function runs the guard first, and the skill says the guard is the first line.
- **`npm test`:** 380 passed, 0 failed.
