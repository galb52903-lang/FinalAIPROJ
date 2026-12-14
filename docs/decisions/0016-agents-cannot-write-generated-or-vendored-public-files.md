# 0016. Agents may not write generated, vendored, control or locally-run files

- **Status:** proposed
- **Date:** 2026-12-14
- **Research:** docs/05-agent-console-and-security.md, docs/architecture-plan.md §1, decision 0015, step 12 security review (Vera)
- **Amends:** [0007](0007-agent-paths-and-approve.md) (as amended by [0011](0011-no-agent-edits-to-sw.md))

## Decision

Agent proposals may still write `public/**`, `docs/**`, `knowledge/**`, `data/*.json` and `tests/**`, except the paths below.

**Denied paths:**

| Denied | Why |
| --- | --- |
| `public/_*` | Every Netlify control file in the publish root (`_headers`, `_redirects`, any later one). Replaces the single `public/_headers` entry. |
| `public/sw.js` | Unchanged from 0011 |
| Root-level `public/*.js` and `public/*.mjs` | A second service worker registered from the root could take over the whole site; this extends 0011. Page code lives in `public/js/**`. |
| `public/vendor/**` | Pinned third-party code (supabase-js) |
| `public/config.js` | Generated at build (decision 0015) |
| `public/data/**` | Generated copies of `data/*.json` |
| `tests/**/*.{js,mjs,cjs}` and `knowledge/**/*.{js,mjs,cjs}` | Code that runs on the developer's machine (`npm test`, worked examples) |
| Any path with a dot-segment | `.env`, `.github/`, `.npmrc`; also `.` and `..` |
| Secret-looking file names anywhere | `.env*`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.crt`, `id_rsa*`, `credentials*`, `secret*` |

**Where it is enforced:** `netlify/functions/_lib/allowlist.mjs` checks these rules when a proposal is stored and again at Approve, on the files the database returns. Its tests cover each denied pattern.

**Agents can still change:**

- `tests/**` data files: fixtures and JSON;
- `knowledge/**` notes: Markdown and JSON;
- page code in `public/js/**`.

## Why

- **`public/_redirects`** could add a proxy or rewrite rule that gets around the CSP or shadows `/api/*`. Netlify reads every `_`-prefixed control file in the publish root, not only `_headers`.
- **A root-level script** such as `public/sw2.js` can be registered as a service worker with scope `/`. That reopens the risk 0011 closed.
- **`public/vendor/supabase-js.mjs`** runs with the super admin's session on every page, and nobody can review a minified diff.
- **`public/config.js` and `public/data/**`** are overwritten on every build. An agent edit there would be lost, or would hide a wrong value until the next deploy. Agents change `data/*.json` instead.
- **Test and knowledge scripts run on the developer's machine,** with their files and credentials, outside the browser sandbox and the CSP. A proposal could plant code that runs at the next `npm test`.
- **Dot-segments and secret-looking names** cover config and credential files that agents never need.

## Residual risk the user accepts

**An approved change in `public/js/**` runs in the browser with the super admin's session.** It could read or change anything the admin can through RLS and the admin RPCs. The mitigations:

- **The diff matches the commit.** Approve checks that the stored diff matches the files being committed, so the admin approves exactly what is committed. The server computes the diff (`_lib/diff.mjs`); the model never writes it.
- **Hidden characters are rejected.** Proposals with bidirectional-control or invisible Unicode characters are refused, so the diff cannot show something different from what runs.
- **At most 12 approvals a month** (decision 0012). This limits how many changes can ship.
- **The CSP:**
  - `script-src 'self'` with no external hosts;
  - `connect-src` limited to the site and the one Supabase project (decision 0015).
  
  So injected code cannot load remote scripts or send data to other hosts.
- **The admin's own read of each diff is the last check.**

## Consequences

- An agent that needs a new vendored library, header, redirect, root-level script or test runner code asks a human in Claude Code.
- **Agents can propose test data but not test code.** New tests are written by a human or by an expert agent in Claude Code, not through the Agent Console.
- Quinn is implementing the full list in `allowlist.mjs` in step 12. If the user rejects this record, the code must be relaxed to match 0007 and 0011.
- Once this is accepted, `docs/05-agent-console-and-security.md` and the allow-list comment should cite this record.
