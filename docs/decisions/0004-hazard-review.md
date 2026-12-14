# 0004. Hazard-flagged listings wait for admin review

- **Status:** accepted
- **Date:** 2026-12-14
- **Research:** docs 02, 06

## Decision

Listings with hazard_flag = true (set by the AI or by reports) are saved as pending_review and are never auto-published. Only super_admin can publish or reject them.

## Why

Circlo must not become a channel for RCRA hazardous or universal waste.

## Consequences

Needs an admin review queue page and tests that pending listings are not public.
