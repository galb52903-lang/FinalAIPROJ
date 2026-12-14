# 0002. Supabase for database, storage and login

- **Status:** accepted
- **Date:** 2026-12-14
- **Research:** docs 04

## Decision

Supabase provides Postgres with row level security, a private Storage bucket served through signed URLs, and Auth (email and password, plus Google added in step 11).

## Why

A marketplace needs accounts, relational data and photo storage. Supabase covers all three on its Free plan, and the browser can use it safely with the publishable key plus RLS.

## Consequences

Every table needs RLS policies and tests. The Free plan pauses a project after 1 week of inactivity.
