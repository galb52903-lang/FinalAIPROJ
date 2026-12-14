# 0016. Agents may not write generated, vendored or Netlify control files in public/

- **Status:** proposed
- **Date:** 2026-12-14
- **Research:** docs/05-agent-console-and-security.md, docs/architecture-plan.md §1, decision 0015
- **Amends:** [0007](0007-agent-paths-and-approve.md) (as amended by [0011](0011-no-agent-edits-to-sw.md))

## Decision

Agent proposals may still write `public/**`, `docs/**`, `knowledge/**`, `data/*.json` and `tests/**`. Within `public/`, these paths are now denied too:

- `public/_*`: every Netlify control file in the publish root (`_headers`, `_redirects`, and any later one). This replaces the single `public/_headers` entry.
- `public/sw.js`: unchanged from 0011.
- `public/vendor/**`: pinned third-party code (supabase-js).
- `public/config.js`: generated at build (decision 0015).
- `public/data/**`: generated copies of `data/*.json`.

`netlify/functions/_lib/allowlist.mjs` checks these rules when a proposal is stored and again at Approve. Its tests cover each denied path.

## Why

- **A `public/_redirects` file** could add a proxy or rewrite rule that gets around the CSP or shadows `/api/*`. Netlify reads every `_`-prefixed control file in the publish root, not only `_headers`.
- **`public/vendor/supabase-js.mjs`** runs with the super admin's session in every page. A change there is as dangerous as a change to function code, and nobody can review a minified diff.
- **`public/config.js` and `public/data/**`** are overwritten by `scripts/build.mjs` on every build. An agent edit there would be silently lost, or would hide a wrong value until the next deploy. Agents change `data/*.json` instead.

## Consequences

- An agent that needs a new vendored library, a header or a redirect asks a human in Claude Code.
- `allowlist.mjs` already enforces these rules (step 12 security review, done before this record). If the user rejects this record, the code must be relaxed to match 0007 and 0011.
- `docs/05-agent-console-and-security.md` and the allow-list comment should point to this record once it is accepted.
