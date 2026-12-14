# Worked example: wave plan for "Build the Circlo MVP"

This is how the orchestrator turns one request into parallel waves, briefs and handoffs. The pattern comes from the `orchestrate-waves` skill. Claude Code lets a subagent start its own subagents, by default up to three layers below the main conversation, so the orchestrator can launch experts directly.

## Wave 1: design (launched together, in one message)

| Expert | Task | Inputs | Output |
| --- | --- | --- | --- |
| software-architect | Folder layout, function list, interfaces | docs/04, docs/05, decisions | `docs/architecture-plan.md` |
| supabase-data-engineer | Migrations and RLS for all tables, plus seed data | docs/04, docs/06 | `supabase/migrations/*`, RLS tests |
| trust-safety-expert | Prohibited list, review queue spec, policy text | docs/06 | `docs/trust-safety-spec.md` |
| ux-designer-apple-hig (Wren) | Flows and copy for every screen | docs/01, docs/06, docs/07 | `docs/ux-flows.md` |

## Wave 2: build (everything whose inputs are now ready, launched together)

| Expert | Waits for | Task |
| --- | --- | --- |
| ui-designer-apple-liquid-glass (Sable) | Wren's flows | Tokens, components, screen specs |
| api-integration-expert | architect's function list | `geocode`, `refresh-prices`, data files |
| matching-pricing-engineer | architect, data engineer schema | `match` and the scoring library |
| ai-material-identification-engineer | architect, trust-safety hazard rules | `identify-material` |
| agent-console-engineer | architect | Agent functions and the Agents page logic |
| pwa-mobile-engineer | architect | Manifest, service worker, camera |
| netlify-engineer | architect | `netlify.toml`, `_headers`, env var docs |

## Wave 3: peer review (all in parallel)

- **security-engineer** reviews every function, migration, header and the approve flow.
- **Sable and Wren** review the built screens on phone viewports.
- **matching-pricing-engineer** reviews the api-integration-expert's cached data shape, and the reverse.
- **trust-safety-expert** reviews the hazard prompt and the review queue.

Findings go back to their authors as a fix wave.

## Wave 4: release gate

- **qa-engineer** runs the unit, contract, RLS, function and Playwright tests on phone and desktop, plus the axe scans.
- **netlify-engineer** runs `netlify dev` end to end and checks the credit budget.

## Example brief (wave 2, ai-material-identification-engineer)

> **Goal:** build `netlify/functions/identify-material.mjs` as specified in docs/02.
>
> **Read first:** docs/02, docs/06, decisions 0004 and 0006, your knowledge folder.
>
> **Inputs:**
> - the architect's interface: `POST /api/identify-material {listing_id, photo_paths[]}` returns `{draft, status, lowConfidence}`;
> - the trust-safety hazard rules: `docs/trust-safety-spec.md` §2;
> - the data engineer's `ai_usage` table: `supabase/migrations/0003_ai_usage.sql`.
>
> **Return:** the function, a validator, fixtures, and tests with Claude mocked.
>
> **Done when:** all tests pass and hazards return `pending_review`.

## Example handoff routing

```
ai-material-identification-engineer → Handoffs:
  to supabase-data-engineer: need column listings.ai_confidence numeric
  to ux-designer-apple-hig: copy for "Please check these details" when confidence < 0.6
orchestrator → sends the first to the data engineer (fix wave), the second to Wren, and records both.
```
