# Platform facts the architecture depends on

This is a digest. Each line points to the full note, which has its source link (all retrieved 2026-12-14).

| Fact | Value | Full note |
| --- | --- | --- |
| Netlify synchronous and streaming function | 60 s; streamed response up to 20 MB | `knowledge/netlify-engineer/docs/functions.md` |
| Netlify background function | 15 min, 256 KB payload, returns 202 | same |
| Netlify scheduled function | 30 s, UTC cron, published deploys only | same |
| Netlify buffered payload | 6 MB (about 4.5 MB binary) | same |
| `_headers` | Static files only, not function responses | `knowledge/netlify-engineer/docs/env-secrets-headers.md` |
| Netlify Free | 300 credits a month; a production deploy costs 15 | `knowledge/netlify-engineer/docs/pricing-credits.md` |
| Supabase Free | 500 MB DB, 1 GB storage, 5 GB egress, 2 projects, **paused after 1 week idle** | `knowledge/supabase-data-engineer/docs/keys-auth-and-plan.md` |
| Supabase keys | Publishable in the browser; secret bypasses RLS; legacy keys deprecated early 2027 | same |
| Supabase grants | New public tables may be granted to anon and authenticated, so revoke first | `knowledge/supabase-data-engineer/docs/rls.md` |
| Storage | Private bucket plus signed URLs; a public bucket ignores policies | `knowledge/supabase-data-engineer/docs/storage.md` |
| Claude image | `ceil(w/28)×ceil(h/28)` tokens; Circlo resizes to 1568 px | `knowledge/ai-material-identification-engineer/docs/claude-vision.md` |
| Claude JSON output | `output_config.format`; no min/max or length constraints | `…/structured-outputs-and-caching.md` |
| GitHub commit | Git Data API, one commit, PATCH ref without force (422 if main moved) | `knowledge/agent-console-engineer/docs/github-git-data-api.md` |
| Open-Meteo free API | **Non-commercial only** | `knowledge/api-integration-expert/docs/open-meteo-geocoding.md` |
| BLS v1 | 25 queries a day, no key | `knowledge/api-integration-expert/docs/bls-ppi.md` |
| PWA | HTTPS, manifest, 192 and 512 icons; iPhone installs via Share | `knowledge/pwa-mobile-engineer/docs/installable-pwa.md` |
| Sub-agents | Nest up to 3 layers; fresh context each | `knowledge/agent-builder/docs/claude-code-subagents.md` |

**Architecture consequences:**

- **Photos go straight from the browser to Storage.** Functions receive paths, never bytes.
- **Long agent runs use a background function and store their results in Supabase.**
- **Every function sets its own security headers.**
- **Before a commercial launch,** decide on an Open-Meteo plan, and plan for Supabase pausing on the Free plan.
