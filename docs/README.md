# Circlo research docs

Circlo is a B2B marketplace PWA on Netlify. Businesses list surplus industrial materials, Claude identifies them from a photo, and buyers find ranked matches nearby. This folder is the reference that the expert agents read before they design or build anything.

Research date: 2026-12-14. Every file lists its sources (official docs, read on that date).

## Topics

| # | File | Summary |
| --- | --- | --- |
| 1 | [01-use-case-and-scoring.md](01-use-case-and-scoring.md) | Users, revenue model, material taxonomy, the 0 to 100 match score, price insight from BLS PPI, and CO2e avoided from EPA WARM v16 factors |
| 2 | [02-ai-material-identification.md](02-ai-material-identification.md) | Photo to draft listing with Claude vision and structured outputs; hazard flag; about $0.01 per identification |
| 3 | [03-pwa-installability.md](03-pwa-installability.md) | Manifest, service worker, iPhone vs Android install, camera capture, when to use Capacitor |
| 4 | [04-architecture.md](04-architecture.md) | Static site, Netlify Functions and Supabase; data model and RLS; platform limits; Stripe Connect later |
| 5 | [05-agent-console-and-security.md](05-agent-console-and-security.md) | Agents page, chat streaming, background proposals, atomic GitHub commits, security rules, environment variables |
| 6 | [06-trust-safety-compliance.md](06-trust-safety-compliance.md) | RCRA hazardous waste, prohibited items, verification, abuse limits, privacy |
| 7 | [07-testing-and-accessibility.md](07-testing-and-accessibility.md) | Unit, contract, RLS, function and Playwright tests; WCAG 2.2 AA |
| – | [expert-roster.md](expert-roster.md) | The 15 expert agents, their jobs, and the 17 skills they share |

## Key findings that shape the design

- **Netlify functions stop at 60 seconds**, for both synchronous and streaming functions. Code proposals run as background functions, which have 15 minutes.
- **Netlify's site password needs a paid plan.** Supabase login with a `super_admin` role protects the Agent Console instead.
- **Netlify Free has 300 credits a month, and each production deploy costs 15.** Every Approve triggers a deploy, so the budget allows about 20 a month.
- **Supabase Free pauses a project after 1 week of inactivity.** It also has 500 MB of database and 1 GB of file storage, so photos are resized to 1568 px before upload.
- **The Open-Meteo free API is non-commercial only.** It is fine for the MVP and demos. A commercial launch needs its paid plan or another geocoder.
- **The BLS API works without a key** (v1: 25 queries a day), which is enough for one cached daily refresh. The PPI is an index, not a dollar price, so price insight combines the BLS trend with Circlo's own comparable listings.
- **Supabase is deprecating the `anon` and `service_role` keys in early 2027.** Use `sb_publishable_…` in the browser and never the secret key.

## Decisions for the MVP

All nine were accepted on 2026-12-14. Each one is recorded in [decisions/](decisions/README.md).

1. The MVP covers listing with AI identification, search, matching, messaging, price insight and CO2e. Payments, subscriptions, logistics and analytics come later.
2. Supabase provides the database, photo storage (private bucket and signed URLs) and login.
3. Anyone can browse published listings. Contact details, listing and messaging need sign-in.
4. Hazard-flagged listings go to admin review and are never auto-published.
5. Messaging uses polling (every 10 s while a conversation is open); Supabase Realtime can come later.
6. Each user has a daily AI limit: 10 identifications (30 for verified businesses).
7. Agents may change only allow-listed paths (`public/`, `docs/`, `knowledge/`, `data/*.json`, `tests/`). Approve commits straight to `main` as one atomic commit.
8. Circlo stays on the Netlify Free and Supabase Free plans for now, with a fine-grained GitHub token for this repository only.
9. `BLS_API_KEY` is optional; Circlo starts with BLS v1.

## Open questions

- Which competitors to benchmark, and their fees. Competitor sites could not be opened in this session.
- The exact titles of the BLS PPI series in the mapping, plus series for plastic resins and construction materials.
- Whether to allow regulated non-hazardous industrial waste (for example scrap metal to licensed recyclers), and the Florida rules for scrap dealers and C&D debris.
- How to automate business verification (a state registry, SEC EDGAR, or Stripe onboarding later).
- Apple's Web Push requirements for Home Screen apps could not be read in this session. They are not needed for the MVP.
