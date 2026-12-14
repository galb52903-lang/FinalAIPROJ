# 5. Agent Console and its security

The Agents page lets the super admin see every agent in `.claude/agents/`, chat with any of them, and approve code changes they propose. The Claude API is called only from Netlify Functions. A commit reaches GitHub only after the super admin clicks Approve, and Netlify redeploys from that commit.

Retrieved 2026-12-14. Sources are listed at the end.

## What the page does

1. **List agents.** At build time, a script reads every `.claude/agents/*.md` file. It takes `name`, `description` and `model` from the frontmatter (Claude Code subagent fields: `name` and `description` are required; `model` can be `sonnet`, `opus`, `haiku`, `fable`, a full model ID or `inherit`) and the personality from the body. It writes `agents.json` to `netlify/functions/_generated/`, bundled with the functions, **not** into `public/`: public files can be downloaded by anyone. The `agents` function serves it to super admins only.
2. **Chat.** `POST /api/agent-chat {agent, messages}`. The function builds the system prompt from the agent's file and its `knowledge/<agent>/` folder, maps the alias to an API model ID, and streams the Claude response back as server-sent events.
3. **Propose.** When the user asks for a change, `POST /api/agent-propose` starts a **background function**. It asks the agent, using a tool definition, for a list of `{path, new_content}` edits. It checks them against the path allow-list, stores a diff in `agent_proposals`, and sets the status to `ready`. The browser polls the status.
4. **Approve.** The user reviews the diff and clicks Approve. `POST /api/agent-approve {proposal_id}` re-checks everything and commits the files to `main` as one commit. Netlify then builds and deploys.

## Alias to model ID mapping

| Agent file `model:` | Claude API model ID | Price (input / output per million tokens) |
| --- | --- | --- |
| `opus` | `claude-opus-5-5` | $4 / $20 |
| `sonnet` | `claude-sonnet-5-5` | $2 / $10 |
| `haiku` | `claude-haiku-5-5` | from $0.10 / $0.50 |
| `fable` | `claude-fable-5-2` | $8 / $40 |
| `inherit` or missing | `claude-sonnet-5-5` (Circlo default) | |

Keep this table in one file, `netlify/functions/_lib/models.mjs`. Model IDs change, and `data/*.json` is not the place: agents may edit that folder (decision 0007), and a bad model ID would break every agent call.

## Long jobs within Netlify's limits

| Job | Function type | Limit | Approach |
| --- | --- | --- | --- |
| Chat reply | Streaming | 60 s, 20 MB | Stream tokens. Cap `max_tokens` (for example 2,000) so a reply ends well within 60 s. If the time runs out, the UI shows "Reply cut off, ask to continue". |
| Code proposal | Background | 15 min; 256 KB request; returns 202 at once | Send only the proposal ID in the request. The function loads the context itself, runs the tool-use loop, and writes the result to `agent_proposals`. It is idempotent, because Netlify retries a failed background function after 1 and then 2 minutes. |
| Approve and commit | Synchronous | 60 s | A handful of GitHub API calls, a few seconds in total |

Claude's tool use works like this:

- Tools are defined with `name`, `description` and `input_schema`, and `strict: true` turns on strict schema validation.
- Claude answers with `stop_reason: "tool_use"` and `tool_use` blocks.
- The function replies with a `user` message holding `tool_result` blocks.

## Committing to GitHub

Use the **Git Data API** so a multi-file change is one atomic commit:

1. `GET /repos/{owner}/{repo}/git/ref/heads/main` gets the current commit SHA.
2. `POST /repos/{owner}/{repo}/git/blobs` creates one blob per file.
3. `POST /repos/{owner}/{repo}/git/trees` creates a tree with `base_tree` set to the current tree and the new blobs.
4. `POST /repos/{owner}/{repo}/git/commits` creates a commit with a message naming the agent and the proposal ID.
5. `PATCH /repos/{owner}/{repo}/git/refs/heads/main` moves main to the new commit, **without `force`**. The update then fails if `main` moved since step 1, instead of overwriting someone's work, and the UI asks the user to regenerate.

The simpler `PUT /repos/{owner}/{repo}/contents/{path}` endpoint does one file per commit and needs the file's current `sha`. GitHub says it conflicts when used in parallel with delete calls. It is fine for single-file changes, but the Git Data API is the default for Circlo.

Fine-grained tokens need **Contents: read and write** on the repository for these endpoints. The authenticated REST rate limit is 5,000 requests per hour, far above Circlo's needs.

## Security rules, in order of importance

1. **No secrets in the browser.**
   - `ANTHROPIC_API_KEY`, `GITHUB_TOKEN` and (optional) `BLS_API_KEY` live only in Netlify environment variables, scope **Functions**, marked **Contains secret values**.
   - The browser only ever gets `SUPABASE_URL` and the publishable key (`sb_publishable_…`). Supabase says the publishable key is safe to expose, because it can only reach what RLS allows.
   - Never use the Supabase secret key (`sb_secret_…`, which bypasses RLS) in the browser.
2. **Every function checks identity and role on every request.**
   - The function verifies the Supabase access token with `supabase.auth.getClaims()`. It checks the JWT against the project's JWKS, and it is preferred over `getUser`, which calls the Auth server every time.
   - It then reads `profiles.role` from the database. Only `super_admin` can use `agents`, `agent-chat`, `agent-propose` and `agent-approve`.
   - The role is never taken from the request body or from user-editable metadata.
   - **Login and roles (step 11).**
     - Users sign in with Supabase Auth: email and password, or Continue with Google.
     - A trigger gives every new user a `profiles` row with role `user`. No grant, policy or RPC lets a user change `role` or `business_id`.
     - The only way to become `super_admin` is `supabase/manual/promote-super-admin.sql`, run by hand in the SQL Editor.
     - Only `super_admin` can open the Agents page, chat with agents, Approve, refresh prices and review flagged listings. This is enforced in the functions (403) **and** in the database (`is_super_admin()` inside every admin RPC and policy).
     - Tests: `tests/db/rls.test.sql`.
   - **Signed-in users** can create listings for their own business, run AI identification (within the daily limit), see contact details and message other businesses.
     - RLS limits edits to their own business's listings and reads to conversations their business is part of.
   - **Secrets outside Netlify.** The Google OAuth client secret and the SMTP password live only in the Supabase dashboard (Authentication settings). They are never in code, docs, prompts, Netlify or GitHub.
3. **The GitHub token is limited to this repository.**
   - Fine-grained personal access token, with Repository access: **Only select repositories → this repo**.
   - Permissions: **Contents: Read and write** (Metadata: read is added automatically). Nothing else.
   - Set an expiration (for example 90 days). GitHub also removes tokens that go unused for a year.
4. **Agents can only change an allow-list of paths.** The approve function re-checks every path; it does not trust the proposal record.
   - Allowed: `public/**` (except `public/_headers` and `public/sw.js`), `docs/**`, `knowledge/**`, `data/*.json`, `tests/**`.
   - Denied: `public/_headers`, `public/sw.js`, `netlify/functions/**`, `netlify.toml`, `.github/**`, `.claude/**`, `supabase/**`, `package.json`, lockfiles and any path containing `..`.
   - `public/sw.js` is denied by decision 0011: a bad service worker would be cached on users' phones and is hard to undo.
   - Function code is denied on purpose. An agent that could edit a function could make it print environment variables, so function changes go through a human in Claude Code instead.
   - Limits: at most 10 files and 200 KB per proposal.
5. **Rate and spend limits.**
   - Per-user daily counters in `ai_usage`: 10 AI identifications (30 for verified businesses, decision 0006), and for the super admin 50 agent chat turns and 10 proposals a day (decision 0012).
   - The counters are incremented by `bump_ai_usage(kind)`, a narrow `security definer` function called with the user's JWT (decision 0010). Nothing uses the Supabase secret key.
   - The Anthropic API key belongs to a **separate workspace with a low monthly spend limit**. Claude workspaces can have their own spend and rate limits.
   - Netlify Free has 300 credits a month and each production deploy costs 15, so the super admin gets **at most 12 approvals per calendar month** (decision 0012). The Agents page shows a counter, for example "7 of 12 approvals used this month", and the approve function counts `audit_log` rows with action `approve` before committing.
6. **Approve is an explicit, logged action.**
   - The diff shown is the exact content that will be committed.
   - The proposal is approved once; repeat clicks do nothing.
   - The commit message names the agent, the user and the proposal.
   - An `audit_log` row is written.
   - Deploy Previews are turned off, so only `main` builds.
7. **Headers.** Static files get their headers from `public/_headers`, not `netlify.toml`. Each function sets its own response headers (`content-type`, `cache-control: no-store`). `public/_headers` sets a Content Security Policy:
   - `connect-src` lists only the site itself and the Supabase project host,
   - `frame-ancestors 'none'`,
   - `X-Content-Type-Options: nosniff`,
   - `Referrer-Policy: strict-origin-when-cross-origin`.
8. **Kill switches.**
   - An `AGENTS_ENABLED=false` environment variable makes every agent function return 503.
   - Revoking the GitHub token or the Anthropic key stops all writes and AI calls at once.

## Login threats and controls (step 11)

| Threat | Control | Test |
| --- | --- | --- |
| A user makes themselves `super_admin` | No column grant on `role`; guard trigger; role never read from `user_metadata` | `tests/db/rls.test.sql` 0c, 1b, 3d, 3i |
| A user joins another business to read its drafts and messages | `business_id` set only by `create_business()` (one per user) | 0c, 2c, 3e |
| A stolen or old access token after sign-out or demotion | Tokens cannot be revoked before expiry (1 h), so every function re-reads the role from `profiles` on every request | `auth-guard.test.mjs`, `function-deps.test.mjs` |
| An open redirect through `redirectTo` / `next` | Supabase Redirect URLs allow-list; the client accepts only same-origin paths (`safeNext`) | `auth-client.test.mjs` |
| Account enumeration | The same message for "already registered" and forgot-password, whether or not the account exists | `auth-client.test.mjs` |
| A mail scanner uses up the confirm link | `/auth/confirm` verifies only on a tap | spec screen 4 |
| Tokens in URLs or history | PKCE flow (`?code=`, 5 minutes, single use) | `auth-client.test.mjs` |
| Credential stuffing | Supabase Auth rate limits per IP: 30 sign-ups or resets per 5 minutes, 150 token requests (password sign-ins) per 5 minutes; minimum password length 10. Leaked-password protection needs Pro | manual setting |
| The secret key leaks through a function | No secret key variable exists; `function-deps.mjs` refuses to start if one is set | `function-deps.test.mjs` |
| A user lies about the AI hazard flag | The database keyword prescreen can only raise the flag; users cannot clear it; three reports hide a listing. **Residual risk**, a decision for the user | 5b, 5c, 5g, 8d |

## Why not Netlify's site password

Netlify's basic site-wide password protection is a Pro-plan feature. On credit-based plans the UI replaces it with project visibility settings. It would also lock out the public marketplace. Supabase login with a `super_admin` role protects only the Agent Console and works on the Free plan.

## Environment variables

| Variable | Secret | Where used | Purpose |
| --- | --- | --- | --- |
| `SUPABASE_URL` | No | Browser and functions | Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | No | Browser and functions | Publishable key; access is limited by RLS |
| (none) Google client secret, SMTP password | Yes | **Supabase dashboard only** | Continue with Google; email delivery. Never in Netlify, code or docs |
| `ANTHROPIC_API_KEY` | Yes | Functions | Claude API (AI identification and agents) |
| `GITHUB_TOKEN` | Yes | Functions | Fine-grained PAT for commits to this repo |
| `GITHUB_REPO` | No | Functions | `owner/repo`, so the token is only ever used on this repo |
| `BLS_API_KEY` | Yes (optional) | Functions | BLS API v2; without it v1 is used |
| `AGENTS_ENABLED` | No | Functions | Kill switch |

There is **no Supabase secret key** variable: functions write function-only tables through `security definer` RPCs with the caller's JWT (decision 0010). Do not add one.

## Sources

- Claude Code subagents: https://code.claude.com/docs/en/sub-agents
- Claude tool use: https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview
- Claude streaming: https://platform.claude.com/docs/en/build-with-claude/streaming
- Claude rate and spend limits: https://platform.claude.com/docs/en/api/rate-limits
- GitHub, Repository contents API: https://docs.github.com/en/rest/repos/contents
- GitHub, Git trees: https://docs.github.com/en/rest/git/trees
- GitHub, Git references: https://docs.github.com/en/rest/git/refs
- GitHub, Managing personal access tokens: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
- GitHub, REST API rate limits: https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
- Netlify, Functions limits and streaming: https://docs.netlify.com/build/functions/configuration/ and https://docs.netlify.com/build/functions/api/
- Netlify, Background Functions: https://docs.netlify.com/build/functions/background-functions/
- Netlify, Environment variables: https://docs.netlify.com/build/environment-variables/overview/
- Netlify, Password Protection: https://docs.netlify.com/manage/security/secure-access-to-sites/password-protection/
- Supabase, API keys: https://supabase.com/docs/guides/api/api-keys
- Supabase, `getClaims`: https://supabase.com/docs/reference/javascript/auth-getclaims
- Supabase Auth guides (passwords, Google, redirect URLs, sessions, PKCE, rate limits, SMTP), retrieved 2026-12-14: see knowledge/supabase-auth-engineer/docs/
