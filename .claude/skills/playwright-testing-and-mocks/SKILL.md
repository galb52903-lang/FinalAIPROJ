---
name: playwright-testing-and-mocks
description: "Write Circlo end-to-end tests with Playwright on phone and desktop, with Claude, GitHub and Supabase mocked. Use for e2e, offline, accessibility and Agent Console tests."
---

# Playwright testing and mocks

## Setup

- Projects:
  - `devices['iPhone 13']` (WebKit),
  - `devices['Pixel 7']` (Chromium),
  - Desktop Chrome 1280 × 720.

  Playwright device presets set the user agent, viewport and touch (https://playwright.dev/docs/emulation).
- Run with `--trace off` by default. Turn traces on only to debug a failure.
- Use a test Supabase project or the local Supabase CLI, seeded with demo businesses and listings. Never touch production.

## Mocks

- **Claude.** Route `/api/identify-material` and `/api/agent-*` to fixtures: success, low confidence, hazard flag, 429 spend limit, `max_tokens`.
- **GitHub.** A fake server that records calls. Assert the order is ref, blobs, tree, commit, then ref update, with no `force`.
- **Network off.** Use `context.setOffline(true)` for the offline tests, after the service worker is active.

## Must-have specs

1. browse anonymous
2. sign up and list with the AI prefill
3. hazard → pending_review
4. need → ranked matches
5. two users message; a third cannot read
6. offline browse and blocked create
7. Agent Console: non-admin blocked; chat; propose; diff; approve once

## Accessibility

Run `@axe-core/playwright` on every page in the empty, loaded, error and offline states. Fail on serious or critical issues.
