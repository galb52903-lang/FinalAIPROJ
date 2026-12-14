# 0008. Free plans and a fine-grained token

- **Status:** accepted
- **Date:** 2026-12-14
- **Research:** docs 04, 05

## Decision

Stay on Netlify Free (300 credits a month) and Supabase Free for now. Use a fine-grained GitHub personal access token limited to this repository with Contents: Read and write, expiring in 90 days.

## Why

No cost during development and demos. Least-privilege access for commits.

## Consequences

About 20 production deploys a month; batch agent changes. Rotate the token before it expires.
