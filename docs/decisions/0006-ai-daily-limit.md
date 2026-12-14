# 0006. Daily AI identification limit

- **Status:** accepted
- **Date:** 2026-12-14
- **Research:** docs 02, 05

## Decision

Each user may run 10 AI identifications a day (30 for verified businesses), counted in ai_usage and checked by the function. The Anthropic key sits in a separate workspace with a low monthly spend limit.

## Why

Every signed-in user can spend Claude credits, not only the super admin. About $0.01 per identification.

## Consequences

Users over the limit fill in the form by hand.
