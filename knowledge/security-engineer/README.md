# security-engineer knowledge

Read everything here before answering. Prefer it over memory. Also read `knowledge/supabase-data-engineer/docs/` (RLS, keys) and `knowledge/agent-console-engineer/docs/github-git-data-api.md` (token scope).

| File | Read when |
| --- | --- |
| `docs/owasp-authorization-and-llm.md` | Any function, any role check, anything an agent or model can trigger |
| `docs/owasp-upload-and-csp.md` | Photo upload, `_headers`, CSP |
| `examples/auth-guard.mjs` | The guard every function uses: token, then role from the DB, then the daily limit (401/403/503/429). The AI limit is 10 a day, 30 for verified businesses; usage is counted through the `bump_ai_usage` RPC with the user's JWT |
| `examples/auth-guard.test.mjs` | Tests for the guard |
| `examples/_headers` | The model security headers for `public/_headers` |

## Run

```bash
node --test knowledge/security-engineer/examples/*.test.mjs
```

**Last run, 2026-12-14:** all pass.

**Step 11 review (login, migrations, policies):** see the threat table in `docs/05-agent-console-and-security.md`, under "Login threats and controls".

- **Fixed during review:** `agent_proposals.files` was unbounded. It now holds at most 10 files and 300 KB (test 12n).
- **Residual risks, recorded as decisions for the user:**
  - the client-supplied hazard flag;
  - first-writer `geocode_cache` entries.
- **Watch in every function:** build the Supabase client per request with the publishable key and the caller's `Authorization` header (`knowledge/supabase-auth-engineer/examples/function-deps.mjs`). Never share a client between requests.

**Review lessons from step 8:**

- The PWA demo first rendered listing titles with `innerHTML`. It now uses `textContent`. Watch for this pattern in every screen.
- The CSP comment was corrected: `frame-ancestors` supersedes `X-Frame-Options`.
