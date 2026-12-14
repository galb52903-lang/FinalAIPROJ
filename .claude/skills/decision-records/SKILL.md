---
name: decision-records
description: "Write short architecture decision records (ADRs) in docs/decisions/. Use when a design choice is made, changed or reversed."
---

# Decision records

## Format (docs/decisions/NNNN-slug.md)

```
# NNNN. Title
- **Status:** proposed | accepted | superseded by NNNN
- **Date:** YYYY-MM-DD
- **Research:** docs/0X-....md
## Decision
## Why
## Consequences
```

## Rules

- Number new records after the highest existing number, and add a row to docs/decisions/README.md.
- Never edit an accepted decision's meaning. Write a new record that supersedes it.
- Only the user accepts decisions. Agents write `proposed` records and list them under "Decisions for the user".
- Current accepted decisions are 0001 to 0014. Read them before proposing anything that touches scope, data, security or plans.
