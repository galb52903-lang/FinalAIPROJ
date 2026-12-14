# 0013. Before a commercial launch

- **Status:** accepted
- **Date:** 2026-12-14
- **Research:** docs 01, 04

## Decision

Before Circlo launches commercially:

1. Register a free **BLS API key** and set `BLS_API_KEY` in Netlify. This enables API v2, whose `catalog` option confirms the PPI series titles.
2. Buy Open-Meteo's **commercial plan**. The free API is for non-commercial use only.

Until then Circlo stays a demo or class project on BLS v1 and the free geocoder.

## Why

Series titles cannot be confirmed from v1 responses, and a wrong title would mislabel a price trend. Open-Meteo's terms forbid commercial use of the free API.

## Consequences

- Decision 0009 stays valid for the MVP; this adds a launch gate.
- A cost line for the Open-Meteo plan is added to the launch budget.
- v2 keys must be renewed yearly.
