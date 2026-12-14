# ADR format used in `docs/decisions/`

> Sources: Michael Nygard, "Documenting Architecture Decisions" (2011), https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions · the Circlo `decision-records` skill · Retrieved 2026-12-14 (the original post was not re-read in this session; the format below is the one used in 0001–0009)

- **One decision per file:** `docs/decisions/NNNN-short-slug.md`, numbered in order and never renumbered.
- **Sections:**
  - title;
  - **Status** (proposed, accepted, superseded by NNNN);
  - **Date**;
  - **Research** link;
  - **Decision** (one paragraph);
  - **Why**;
  - **Consequences** (good and bad).
- **Experts write `proposed`.** Only the user's answer, relayed by the orchestrator, makes a decision `accepted`.
- **Never edit an accepted decision's substance.** Write a new ADR that supersedes it, and update the old one's status line.
- **Keep the README index in `docs/decisions/` current.**
