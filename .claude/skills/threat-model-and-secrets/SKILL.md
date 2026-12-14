---
name: threat-model-and-secrets
description: "Threat-model Circlo and keep secrets, headers, allow-lists, spend limits and kill switches correct. Use for security design or review of any change."
---

# Threat model and secrets

## Assets and threats

| Asset | Threat | Control |
| --- | --- | --- |
| ANTHROPIC_API_KEY, GITHUB_TOKEN, BLS_API_KEY | Leak through the browser, logs or agent-edited code | Netlify env vars only, scope Functions, "Contains secret values"; agents cannot edit netlify/functions/** |
| Repository | Strangers or users pushing code | Only `super_admin` reaches agent endpoints; the token is scoped to this repo; the path allow-list; explicit Approve |
| Claude credits | Abuse by signed-in users | Daily per-user limits; a separate Anthropic workspace with a low spend limit |
| Business data | Cross-tenant reads | RLS on every table; private bucket; contact details in a stricter table |
| Users | XSS through listing text or agent output | Render text, not HTML; CSP; sanitize Markdown in chat |
| Netlify credits | Deploy storms from approvals | Cap approvals per day; Deploy Previews off |

## Headers (public/_headers)

- Content-Security-Policy:
  - `default-src 'self'`,
  - `connect-src 'self' https://<project>.supabase.co`,
  - `img-src 'self' https://<project>.supabase.co data: blob:`,
  - `frame-ancestors 'none'`.
- `X-Content-Type-Options: nosniff`.
- `Referrer-Policy: strict-origin-when-cross-origin`.
- `Permissions-Policy: camera=(self), geolocation=(self)`.

## Kill switches

- `AGENTS_ENABLED=false` disables the agent endpoints.
- Revoking the Anthropic key or the GitHub token stops AI calls or commits.

## Review checklist

- No secret is reachable from the front end.
- The auth guard is the first line of every function.
- Every input is validated.
- No `force` push.
- RLS tests pass.
- No new host in CSP without a reason.
