# Circlo expert roster

Circlo needs **16 expert agents** to design, build, test and deploy the marketplace and to run its Agent Console. They share **18 skills**. `supabase-auth-engineer` and the `supabase-auth` skill were added in step 11. The orchestrator is the only agent the user talks to; it routes work to the others and passes results between them.

**Decision recorded:**

- Circlo is a PWA on Netlify, with a static front end and Netlify Functions for the Claude, GitHub and BLS calls.
- Supabase provides the database, photo storage and login. There are no other servers.
- The MVP is:
  - listing with AI identification,
  - search,
  - matching,
  - messaging,
  - price insight,
  - CO2e avoided.
- Payments, subscriptions, logistics and analytics come later.

See [README](README.md) for the research these roles rely on.

## Agents

| # | Agent (file name) | Job, in one line | Main research docs |
| --- | --- | --- | --- |
| 1 | `orchestrator` | Runs the team: plans the work in waves, launches independent experts in parallel, passes outputs between them, and runs peer reviews before accepting work | All |
| 2 | `agent-builder` | The meta agent: creates, fixes and improves agent files, skills and knowledge folders, following the Claude Code subagent and skills docs | 05 |
| 3 | `software-architect` | Owns the overall design (static site, functions, Supabase), the folder layout, the data model boundaries and the decision records | 04, 05 |
| 4 | `api-integration-expert` | Integrates and caches the external data APIs: Open-Meteo Geocoding, BLS PPI and the EPA WARM factor table | 01, 04 |
| 5 | `supabase-data-engineer` | Designs the Postgres schema, migrations, row level security policies, the storage bucket and its policies, and seed data | 04, 06 |
| 6 | `ai-material-identification-engineer` | Builds photo-to-listing with Claude vision and structured outputs, including the hazard flag, confidence handling and cost control | 02 |
| 7 | `matching-pricing-engineer` | Implements the match score, distance, price insight and CO2e math as tested, explainable code | 01 |
| 8 | `trust-safety-expert` | Defines prohibited materials, the hazard review queue, verification levels, abuse limits and the user-facing policy text | 06 |
| 9 | `pwa-mobile-engineer` | Makes Circlo installable and usable on iPhone and Android: manifest, service worker, offline states, camera capture | 03 |
| 10 | `security-engineer` | Threat-models the app, owns the auth and role checks, secrets handling, path allow-list, headers and rate limits | 05, 06 |
| 11 | `agent-console-engineer` | Builds the Agents page: the agent list, streaming chat, background proposals, diff view and atomic GitHub commits on Approve | 05 |
| 12 | `ui-designer-apple-liquid-glass` (persona **Sable**) | Owns the visual design: Apple-style Liquid Glass for navigation and controls only (not content), typography, colour, icons and components, with readable contrast | 03, 07 |
| 13 | `ux-designer-apple-hig` (persona **Wren**) | Owns the flows and information architecture, following Apple's Human Interface Guidelines: browse, list, match, message, review | 01, 06, 07 |
| 14 | `qa-engineer` | Owns the test strategy and release gate: unit, contract, RLS, function and Playwright tests on phone viewports, plus accessibility scans | 07 |
| 15 | `netlify-engineer` | Owns `netlify.toml`, function configuration (background and scheduled), environment variables, headers, deploys and the credit budget | 04, 05 |
| 16 | `supabase-auth-engineer` (persona **Kit**) | Owns Supabase Auth: email and password sign-up, log in, log out and forgot password, Continue with Google, the `profiles` role, redirect URLs, email templates, and the dashboard and Google Cloud steps the user performs | 04, 05, 06 |

**Why no other roles.**

- A separate accessibility tester is not needed: `qa-engineer` runs the scans, and both designers own WCAG in their designs.
- A payments engineer is not needed until Stripe Connect is added after the MVP.
- A Supabase auth engineer was added in step 11, when login was designed (`supabase-auth-engineer`, Kit).

## Skills and who shares them

| Skill | What it covers | Agents that use it |
| --- | --- | --- |
| `orchestrate-waves` | Splitting work into waves, running ready experts in parallel, routing handoffs and peer reviews | orchestrator, software-architect |
| `author-agents-and-skills` | Writing `.claude/agents/*.md` and `.claude/skills/*/SKILL.md` correctly, including frontmatter, `skills:` and knowledge folders | agent-builder, orchestrator |
| `decision-records` | Writing short ADRs in `docs/decisions/` with context, options, decision and consequences | software-architect, orchestrator, security-engineer |
| `claude-api` | Messages API, model IDs, vision, streaming, tool use, prompt caching, 429 handling | ai-material-identification-engineer, agent-console-engineer, software-architect |
| `structured-output-validation` | JSON schemas for `output_config.format`, plus code checks for what schemas cannot enforce | ai-material-identification-engineer, matching-pricing-engineer, agent-console-engineer |
| `netlify-functions` | Function API, streaming, background and scheduled functions, limits, local dev with the Netlify CLI | netlify-engineer, agent-console-engineer, ai-material-identification-engineer, api-integration-expert, matching-pricing-engineer |
| `function-auth-guard` | Verifying the Supabase token with `getClaims`, loading the role, returning 401, 403 or 429 | security-engineer, agent-console-engineer, netlify-engineer, supabase-data-engineer, supabase-auth-engineer |
| `supabase-rls-and-storage` | Migrations, RLS policies with `(select auth.uid())`, the private bucket, folder policies, signed URLs | supabase-data-engineer, security-engineer, trust-safety-expert, qa-engineer, supabase-auth-engineer |
| `supabase-auth` | Email and password, Continue with Google, PKCE and redirect URLs, email templates and SMTP, the `profiles` role trigger, dashboard settings | supabase-auth-engineer, security-engineer |
| `external-api-caching` | Calling Open-Meteo Geocoding and BLS, respecting their limits and terms, and caching results in Postgres | api-integration-expert, matching-pricing-engineer, netlify-engineer |
| `scoring-math` | Match score weights, haversine distance, PPI trend, WARM CO2e formula, with worked examples | matching-pricing-engineer, api-integration-expert, qa-engineer |
| `github-atomic-commits` | Git Data API flow (ref, blobs, tree, commit, ref update without force) with a fine-grained token | agent-console-engineer, security-engineer |
| `threat-model-and-secrets` | Secrets only in Netlify env vars, the path allow-list, CSP headers, kill switches, spend limits | security-engineer, software-architect, agent-console-engineer, netlify-engineer |
| `hazard-moderation` | The prohibited-items list, the hazard prompt rules, the review queue and report flow | trust-safety-expert, ai-material-identification-engineer, ux-designer-apple-hig |
| `pwa-manifest-and-service-worker` | Manifest, icons, caching strategies, offline states, iOS Add to Home Screen, camera input | pwa-mobile-engineer, netlify-engineer, ui-designer-apple-liquid-glass, qa-engineer |
| `apple-hig-design` | Apple Human Interface Guidelines: layout, navigation, typography, materials, touch targets | ui-designer-apple-liquid-glass, ux-designer-apple-hig |
| `accessibility-wcag22` | WCAG 2.2 AA: contrast over glass, focus, target size, labels, live regions | ux-designer-apple-hig, ui-designer-apple-liquid-glass, qa-engineer, pwa-mobile-engineer |
| `playwright-testing-and-mocks` | Device emulation, mocking Claude, GitHub and Supabase, axe scans, offline tests | qa-engineer, pwa-mobile-engineer, agent-console-engineer |

## Skill matrix

● = uses the skill.

| Agent | orch. | author | ADR | claude | schema | netlify | auth | rls | sb-auth | ext-api | math | github | threat | hazard | pwa | hig | a11y | e2e |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| orchestrator | ● | ● | ● | | | | | | | | | | | | | | | |
| agent-builder | | ● | | | | | | | | | | | | | | | | |
| software-architect | ● | | ● | ● | | | | | | | | | ● | | | | | |
| api-integration-expert | | | | | | ● | | | | ● | ● | | | | | | | |
| supabase-data-engineer | | | | | | | ● | ● | | | | | | | | | | |
| ai-material-identification-engineer | | | | ● | ● | ● | | | | | | | | ● | | | | |
| matching-pricing-engineer | | | | | ● | ● | | | | ● | ● | | | | | | | |
| trust-safety-expert | | | | | | | | ● | | | | | | ● | | | | |
| pwa-mobile-engineer | | | | | | | | | | | | | | | ● | | ● | ● |
| security-engineer | | | ● | | | | ● | ● | ● | | | ● | ● | | | | | |
| agent-console-engineer | | | | ● | ● | ● | ● | | | | | ● | ● | | | | | ● |
| ui-designer-apple-liquid-glass | | | | | | | | | | | | | | | ● | ● | ● | |
| ux-designer-apple-hig | | | | | | | | | | | | | | ● | | ● | ● | |
| qa-engineer | | | | | | | | ● | | | ● | | | | ● | | ● | ● |
| netlify-engineer | | | | | | ● | ● | | | ● | | | ● | | ● | | | |
| supabase-auth-engineer | | | | | | | ● | ● | ● | | | | | | | | | |

## How work flows

1. **Design wave.** In parallel:
   - `software-architect`, `supabase-data-engineer`, `supabase-auth-engineer`, `trust-safety-expert`, `ux-designer-apple-hig`
   - `ui-designer-apple-liquid-glass`, which starts once Wren's flows exist.
2. **Build wave.** In parallel:
   - `api-integration-expert`, `matching-pricing-engineer`, `ai-material-identification-engineer`
   - `pwa-mobile-engineer`, `agent-console-engineer`, `netlify-engineer`
3. **Review wave.** `security-engineer` reviews every function and policy. The designers review the UI. Experts review each other's interfaces, for example the matching engineer checks the API expert's cached data shape.
4. **Release gate.** `qa-engineer` runs all the test layers. `netlify-engineer` confirms the deploy and the credit budget.

`agent-builder` runs whenever an agent, skill or knowledge folder needs to change. All handoffs go through `orchestrator`.

Each agent's first name, model (opus, sonnet or haiku) and personality are listed in [agent-brains.md](agent-brains.md).
