# 0012. Agent Console limits; AI output schema change

- **Status:** accepted
- **Date:** 2026-12-14
- **Research:** docs 02, 05

## Decision

**1. Agent Console limits** for the super admin:

- at most **12 approvals per calendar month**, shown as a counter on the Agents page ("7 of 12 approvals used this month"),
- **50 chat turns** and **10 proposals** per day.

This replaces "5 approvals a day".

**2. AI output schema** (docs/02):

- add `uncertain_fields`: an array of field names, each from a fixed enum, listing the fields the supplier should check,
- make `warm_material` an enum of the 25 WARM v16 names plus `"none"` (names in `knowledge/api-integration-expert/examples/warm-v16.json`), so the model cannot invent a name.

## Why

- Netlify Free has 300 credits a month and each production deploy costs 15. Twelve approvals use 180 credits and leave room for compute and bandwidth. A daily cap of 5 would allow 150 approvals a month, far over budget.
- The chat and proposal caps stop a stuck loop from spending Claude credits.
- An enum catches a bad `warm_material` at the API, not after. `uncertain_fields` tells the form which fields to highlight, which a single `confidence` number cannot.

## Consequences

- The monthly count comes from `audit_log` (action `approve`); the daily counters sit in `ai_usage` through `bump_ai_usage` (decision 0010).
- The WARM enum must be regenerated when `warm-v16.json` changes. A test compares the two.
