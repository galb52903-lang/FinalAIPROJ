# Circlo

Circlo is a B2B marketplace, delivered as an installable PWA on Netlify, for surplus industrial materials. Suppliers photograph a material, Claude drafts the listing, and buyers find ranked matches nearby, with a price insight and an estimate of CO2e avoided. The deployed app also has an Agent Console, where the super admin chats with this team and approves code changes.

## Stack

- **Front end.** A static PWA in `public/`.
- **Server code.** Netlify Functions in `netlify/functions/`, only where a secret or server check is needed:
  - Claude API,
  - GitHub API,
  - BLS and geocoding cache,
  - matching.
- **Data.** Supabase: Postgres with row level security, a private Storage bucket, and Auth.
- **No other servers.**

## Where to read first

- `docs/README.md`: the research index, key findings and open questions.
- `docs/01` to `docs/07`: the research, one topic per file, with sources.
- `docs/decisions/`: accepted decisions 0001 to 0013. Follow them; propose changes instead of making them.
- `docs/expert-roster.md`: who does what, and which skills each agent has.
- `docs/agent-brains.md`: each agent's name, model and personality.
- `knowledge/<agent>/`: each agent's own notes from official docs and its worked examples. Agents read their folder before answering (see `knowledge/README.md`).

## The team

The 16 expert agents are defined in `.claude/agents/`, and the 18 shared skills in `.claude/skills/<name>/SKILL.md`. Each agent preloads its skills through the `skills:` field.

| Agent | Area |
| --- | --- |
| `orchestrator` (Maya) | Runs the team; the only agent the user needs to talk to |
| `agent-builder` (Felix) | Builds and fixes agents, skills and knowledge folders |
| `software-architect` (Theo) | Overall design, folder layout, decisions |
| `api-integration-expert` (Remy) | Open-Meteo Geocoding, BLS prices, EPA WARM data |
| `supabase-data-engineer` (Dana) | Schema, RLS, storage, seed data |
| `supabase-auth-engineer` (Kit) | Sign-up, log in, Google sign-in, sessions, profile roles |
| `ai-material-identification-engineer` (Iris) | Photo-to-listing with Claude vision |
| `matching-pricing-engineer` (Milo) | Match score, distance, price insight, CO2e |
| `trust-safety-expert` (Ruth) | Prohibited materials, review queue, verification |
| `pwa-mobile-engineer` (Nico) | Installable, offline, camera |
| `security-engineer` (Vera) | Threat model, auth, secrets, reviews |
| `agent-console-engineer` (Quinn) | Agents page, chat, proposals, GitHub commits |
| `ui-designer-apple-liquid-glass` (Sable) | Visual design |
| `ux-designer-apple-hig` (Wren) | Flows and copy |
| `qa-engineer` (Tess) | Tests and release gate |
| `netlify-engineer` (Juno) | Config, env vars, deploys, credit budget |

## How the team works

- **The orchestrator runs experts in parallel.** It plans the work in waves and launches every expert whose inputs are ready at the same time. It waits only when one expert needs another's output.
- **Agents hand work to each other through the orchestrator.** An expert never calls another expert directly. It lists what others need under **Handoffs** in its answer, and the orchestrator routes it.
- **Peer review before acceptance.**
  - `security-engineer` reviews every function, policy and header.
  - Sable and Wren review every screen.
  - `qa-engineer` reviews every feature.
- **Decisions belong to the user.** Experts list them under **Decisions for the user**. The orchestrator asks them together.
- **Changes to the team itself** (agents, skills, knowledge) go through `agent-builder`.

## Rules for everyone

- Never put a secret in code, docs, prompts or the browser. `ANTHROPIC_API_KEY`, `GITHUB_TOKEN` and `BLS_API_KEY` live only in Netlify environment variables.
- The browser uses only `SUPABASE_URL` and the publishable key. Never use the Supabase secret key for user requests.
- Every Netlify Function verifies the Supabase token and reads the role from the database (see the `function-auth-guard` skill).
- Every table has RLS, and every policy has a test.
- Prefer official documentation and your knowledge folder over memory. Say when something is unverified.
- Work is committed to `main` (decision 0007 covers Agent Console commits). Each production deploy costs Netlify credits, so batch changes.
