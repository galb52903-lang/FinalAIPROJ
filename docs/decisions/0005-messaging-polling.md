# 0005. Messaging by polling

- **Status:** accepted
- **Date:** 2026-12-14
- **Research:** docs 04

## Decision

An open conversation is refetched every 10 s while visible, and the unread count every 60 s. Supabase Realtime may replace this later.

## Why

Simplest reliable option that fits the free plans.

## Consequences

Up to 10 s delay for new messages.
