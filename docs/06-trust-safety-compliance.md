# 6. Trust, safety and compliance

Circlo moves real materials between businesses, so it must block regulated hazardous waste, keep fake listings out and protect business data. The MVP follows a simple rule: **when in doubt, a listing waits for human review.**

Retrieved 2026-12-14. Sources are listed at the end. This is product research, not legal advice. Have a lawyer review the terms of service before a commercial launch.

## Hazardous and regulated waste (EPA RCRA)

From EPA:

- A solid waste is a **hazardous waste** if it is **listed**, or if it shows one of **four characteristics**: ignitability, corrosivity, reactivity or toxicity.
- The lists are the **F, K, P and U lists** in **40 CFR part 261**.
  - The F list (40 CFR 261.31) covers wastes from common manufacturing and industrial processes.
  - The K list covers wastes from specific industries.
- RCRA manages hazardous waste from **"cradle to grave"**: from generation through transport, treatment, storage and disposal. The generator is responsible for deciding whether its waste is hazardous.
- EPA also has **universal waste** rules for common items such as batteries, including used lithium-ion batteries.

Consequences for Circlo:

| Rule | How it is enforced |
| --- | --- |
| Circlo is not a hazardous-waste broker or transporter. Hazardous or universal waste cannot be listed. | The terms of service, plus a required checkbox on every listing: "This material is not hazardous waste, universal waste, or regulated chemical waste" |
| Prohibited items: chemicals and solvents, drums or containers with unknown contents, batteries, fluorescent lamps and mercury devices, aerosol cans, pesticides, asbestos or suspected asbestos materials, lead-painted materials, treated wood of unknown treatment, oily or contaminated materials, medical waste, electronics | Listed in the listing form help text and in the AI system prompt |
| The AI flags possible hazards | `hazard_flag = true` puts the listing in `pending_review`. Only `super_admin` can publish or reject it. |
| Users can report a listing | A "Report" button creates a moderation item. Three reports hide the listing until it is reviewed. |

## Business verification

| Level | How it is earned | What it unlocks |
| --- | --- | --- |
| None | A new account | Browse, save searches |
| Email verified | Supabase email confirmation, or Google sign-in | Create listings, message, AI identification within the daily limit |
| Verified business (badge) | The admin checks the business name and address against a public registry and records who checked and when | Badge on listings, +5 trust in the match score, higher AI limit |

Public registry lookups are manual in the MVP. Automating them, for example with a state business registry search or SEC EDGAR for public companies, is an open question. Stripe Connect onboarding adds Stripe's own verification once payments are added.

## Fake listings, spam and abuse

- **Rate limits.**
  - New accounts: at most 5 listings and 20 new conversations a day.
  - AI identification: 10 a day for email-verified users and 30 for verified businesses.
- **Required fields.** Every listing needs at least one photo, a quantity, a unit and a city or ZIP.
- **Duplicates.** The same business with the same title and photo hash within 7 days is rejected as a duplicate.
- **Messages.** Plain text only, up to 2,000 characters, with links shown as plain text. Phone numbers and emails are allowed, because the buyer and supplier need them to arrange pickup.
- **Blocking.** Either side can block the other, which hides that business's messages and listings.
- **Admin queue.** One page for super admins shows flagged listings, reported listings and reported users, with Approve, Reject and Suspend actions, all written to `audit_log`.

## Privacy of business data

- Listings show the city or ZIP area, never the street address. Pickup addresses are shared in messages, by the supplier's choice.
- Contact details (email, phone) are only visible to signed-in users, and are stored in a table with stricter row level security.
- A conversation is visible only to its two businesses. A test must prove that a third business cannot read it (see [07-testing-and-accessibility](07-testing-and-accessibility.md)).
- Photos are in a private bucket. Only published listings get signed URLs.
- Users can delete their account; their listings are then removed and their messages anonymized.

## Payments and KYC (later phase)

With Stripe Connect, suppliers onboard as connected accounts, and Stripe collects their verification information. Circlo does not handle card numbers or bank details. Circlo's commission is the `application_fee_amount` on a destination charge.

## Open questions

- Should Circlo allow regulated but non-hazardous industrial wastes, for example scrap metal sold to licensed recyclers? State rules vary.
- Florida-specific rules for C&D debris and scrap-metal dealers need checking before launch in South Florida.

## Sources

- EPA, Learn the Basics of Hazardous Waste: https://www.epa.gov/hw/learn-basics-hazardous-waste
- EPA, Defining Hazardous Waste: https://www.epa.gov/hw/defining-hazardous-waste-listed-characteristic-and-mixed-radiological-wastes
- Supabase, Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase, Storage access control: https://supabase.com/docs/guides/storage/security/access-control
- Stripe Connect: https://docs.stripe.com/connect
- Stripe destination charges: https://docs.stripe.com/connect/destination-charges
