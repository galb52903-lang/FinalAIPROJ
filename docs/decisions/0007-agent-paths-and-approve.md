# 0007. Agent path allow-list; Approve commits to main

- **Status:** accepted, amended by [0011](0011-no-agent-edits-to-sw.md)
- **Date:** 2026-12-14
- **Research:** docs 05

## Decision

Agents may change only public/** (except public/_headers), docs/**, knowledge/**, data/*.json and tests/**. Approve commits the whole proposal straight to main as one atomic commit through the Git Data API, without force.

## Why

Function code, config, migrations and agent definitions stay human-reviewed, so an agent cannot expose secrets. One commit per proposal keeps history clean.

## Consequences

Each Approve triggers one Netlify production deploy (15 credits).
