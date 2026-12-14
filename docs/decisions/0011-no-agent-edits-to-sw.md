# 0011. Agents may not change public/sw.js

- **Status:** accepted
- **Date:** 2026-12-14
- **Research:** docs 03, 05
- **Amends:** [0007](0007-agent-paths-and-approve.md)

## Decision

`public/sw.js` joins `public/_headers` on the denied list. Agents may change `public/**` except `public/_headers` and `public/sw.js`, plus `docs/**`, `knowledge/**`, `data/*.json` and `tests/**`.

## Why

The service worker runs with control over every request the app makes. A bad or malicious edit would be cached on users' phones and be hard to undo, because it can intercept the update check itself. It stays human-reviewed, like function code.

## Consequences

- Service worker changes go through a human in Claude Code.
- The allow-list code and its test (`knowledge/agent-console-engineer/examples/allowlist.mjs`) reject `public/sw.js`.
