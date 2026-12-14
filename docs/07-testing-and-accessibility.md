# 7. Testing and accessibility

Every number Circlo shows (match score, price insight, CO2e) is unit-tested. Every external API is tested against recorded responses. The main flows run in a real browser on phone-sized screens. Accessibility targets **WCAG 2.2 level AA**.

Retrieved 2026-12-14. Sources are listed at the end.

## Test layers

| Layer | Tool | What it covers |
| --- | --- | --- |
| Unit | Node's built-in test runner or Vitest | Match score factors and weights, the haversine distance, CO2e math against the WARM table, price insight labels, path allow-list, alias-to-model mapping, rate-limit counters |
| Contract | Recorded fixtures in `tests/fixtures/` | Open-Meteo Geocoding response (city and ZIP), BLS v1 response (including the "Series does not exist" message), Claude structured-output response, GitHub Git Data responses. Run against the real APIs manually, offline in CI. |
| Database | SQL tests against a local or test Supabase project | Row level security: a user cannot change their own role; business A cannot read business B's conversation; anonymous users see only `published` listings; storage uploads outside your own folder fail |
| Function | Netlify Functions called with mocked Claude, GitHub and Supabase | 401 without a token; 403 for a non-super-admin on agent endpoints; 429 over the daily limit; a hazard-flagged listing becomes `pending_review`; a denied path in a proposal is rejected at approve time |
| End to end | Playwright | The flows below, on phone and desktop |
| Lighthouse | Lighthouse CI | PWA installability, performance budget, accessibility score |

## Key end-to-end flows

1. **Browse.** An anonymous visitor searches "HDPE within 25 miles of 33139" and sees results sorted by distance, with no contact details.
2. **Sign up and list.** The user signs up, takes a photo (Playwright sets a file on the input), sees the AI-prefilled form (Claude is mocked), edits a field and publishes.
3. **Hazard path.** A mocked Claude response with `hazard_flag: true` sends the listing to `pending_review`, and it is not visible to the public.
4. **Match.** A buyer posts a need and sees ranked matches with three reasons each.
5. **Message.** Two test users exchange messages; a third user gets nothing.
6. **Offline.** The service worker is active and the network is cut: the browse page shows cached results and the offline banner, and Create listing shows "You need a connection".
7. **Agent Console.** Only the super admin sees agents. Chat streams (mocked), a proposal shows a diff, Approve calls the mocked GitHub API in the right order (ref, blobs, tree, commit, then a ref update without force), and a second click does nothing.

## Devices

Playwright emulates devices from its `devices` registry, which sets user agent, screen size, viewport and touch. Run every e2e test on:

- `devices['iPhone 13']` (WebKit)
- `devices['Pixel 7']` (Chromium)
- Desktop Chrome at 1280 × 720

Playwright can also emulate geolocation, which is useful for a "Use my location" button.

## Mocking rules

- Never call the real Claude API in automated tests. Mock the HTTP call and return fixtures, including a 429 spend-limit error.
- Use a fake GitHub server or route interception; never commit to the real repository from tests.
- Use a separate Supabase project, or the local Supabase CLI, for database and e2e tests, seeded with demo businesses and listings.

## Accessibility (WCAG 2.2 AA)

WCAG 2.2 was published on 5 October 2023, with an update on 12 December 2024. It has 13 guidelines under 4 principles: perceivable, operable, understandable and robust. Later WCAG versions add success criteria without changing earlier ones.

Circlo checklist:

- Text contrast of at least 4.5:1, or 3:1 for large text, including text over translucent "glass" panels. Test it on the real backgrounds.
- Every photo has alt text. AI-generated listing descriptions can supply it, and the supplier can edit it.
- Score and price badges are not colour-only: they show text such as "Match 82" and "Below typical".
- Touch targets are at least 24 × 24 CSS px (a WCAG 2.2 AA criterion). Aim for 44 × 44 on phones.
- All flows work with the keyboard, with a visible focus ring that is not hidden behind sticky headers (WCAG 2.2 focus criteria).
- Forms have labels, error messages tied to their fields, and no time limits.
- The streaming chat output is announced politely (`aria-live="polite"`), not on every token.
- Automated scans with axe-core in Playwright run on every page and in every state (empty, loaded, error, offline). Do a manual VoiceOver (iPhone) and TalkBack (Android) pass before launch.

## Sources

- Playwright, Emulation: https://playwright.dev/docs/emulation
- W3C, WCAG 2 Overview: https://www.w3.org/WAI/standards-guidelines/wcag/
- MDN, Making PWAs installable: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
- BLS API FAQs (error messages): https://www.bls.gov/developers/api_faqs.htm
