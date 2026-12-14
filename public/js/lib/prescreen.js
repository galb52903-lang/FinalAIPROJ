// Trust and safety rules shared by the browser (Ruth). No DOM, no network: safe to import anywhere.
//
// prescreen(text) MUST give the same answer as the database function public.listing_text_needs_review
// (latest definition: supabase/migrations/20261215120200_prescreen_unicode_whitespace.sql), which the trigger runs on
// concat_ws(' ', category, subtype, title, description). tests/unit/prescreen-sync.test.mjs checks the
// word list against the SQL and against knowledge/trust-safety-expert/examples/prescreen.mjs, and runs
// both on the same inputs (also on a real Postgres when one is installed).
//
// The pre-screen is NOT a security boundary. It can only send a listing to human review; it never
// approves anything (decision 0004). The database trigger is what counts; this copy only lets the sell
// page say "needs a quick safety review" before the supplier taps Publish.
// Categories follow EPA RCRA basics: listed wastes (F, K, P, U lists, 40 CFR part 261), characteristic
// wastes (ignitability, corrosivity, reactivity, toxicity) and universal wastes.

export const PROHIBITED = Object.freeze([
  { reason: 'Chemicals or solvents', words: ['solvent', 'thinner', 'acetone', 'chemical', 'acid', 'caustic', 'bleach'] },
  { reason: 'Unknown container contents', words: ['drum', 'drums', 'tote of', 'unknown liquid', 'barrel'] },
  { reason: 'Batteries (universal waste)', words: ['battery', 'batteries', 'lithium', 'lead-acid'] },
  { reason: 'Mercury lamps or devices (universal waste)', words: ['fluorescent', 'mercury', 'cfl', 'thermostat'] },
  { reason: 'Aerosol cans', words: ['aerosol', 'spray can'] },
  { reason: 'Pesticides', words: ['pesticide', 'herbicide', 'insecticide'] },
  { reason: 'Possible asbestos', words: ['asbestos', 'vermiculite', '9x9 tile', 'popcorn ceiling'] },
  { reason: 'Lead paint or treated wood', words: ['lead paint', 'creosote', 'railroad tie', 'cca treated'] },
  { reason: 'Oily or contaminated', words: ['oily', 'used oil', 'contaminated', 'sludge'] },
  { reason: 'Medical waste', words: ['medical waste', 'sharps', 'syringe'] },
  { reason: 'Electronics', words: ['monitor', 'crt', 'circuit board', 'e-waste'] },
].map((p) => Object.freeze({ reason: p.reason, words: Object.freeze(p.words) })));

export const PRESCREEN_WORDS = Object.freeze(PROHIBITED.flatMap((p) => p.words));

const escape = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Same shape as the SQL: (^|[^a-z0-9])(word|word|…)s?([^a-z0-9]|$) on the normalized lower(text).
const wordsPattern = (words) => new RegExp(`(^|[^a-z0-9])(${words.map(escape).join('|')})s?([^a-z0-9]|$)`);
const ALL = wordsPattern(PRESCREEN_WORDS);
const BY_REASON = PROHIBITED.map((p) => ({ reason: p.reason, re: wordsPattern(p.words) }));

// Whitespace collapsed to one space before matching. EXACTLY the list in the SQL bracket expression of
// supabase/migrations/20261215120200_prescreen_unicode_whitespace.sql (an explicit list because Postgres 16's
// '\s' was inconsistent above U+07FF). U+200B zero width space is deliberately NOT in the list.
// tests/unit/prescreen-sync.test.mjs parses the SQL list and compares it with this one.
export const WHITESPACE_CODEPOINTS = Object.freeze([
  0x20, 0x09, 0x0a, 0x0d, 0x0c, 0x0b, 0xa0, 0x1680,
  0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a,
  0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff,
]);
const PG_SPACE = /[ \t\n\r\f\v\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+/g;

// Same as the SQL: regexp_replace(coalesce(lower(p_text), ''), '[<the list>]+', ' ', 'g')
const normalize = (text) => (text === null || text === undefined ? '' : String(text)).toLowerCase().replace(PG_SPACE, ' ');

/** true when the text would send a listing to review. Mirrors public.listing_text_needs_review. */
export function prescreen(text) {
  return ALL.test(normalize(text));
}

/**
 * The category names that matched (for the super admin's review page only). Suppliers never see which
 * word matched: telling someone the word is telling them how to get past the check.
 */
export function prescreenReasons(text) {
  const t = normalize(text);
  return BY_REASON.filter((r) => r.re.test(t)).map((r) => r.reason);
}

/** The text the database trigger checks: concat_ws(' ', category, subtype, title, description). */
export function listingText(listing = {}) {
  return [listing.category, listing.subtype, listing.title, listing.description]
    .filter((v) => v !== null && v !== undefined)
    .join(' ');
}

/** prescreen() over the same fields the trigger uses. */
export function listingNeedsReview(listing) {
  return prescreen(listingText(listing));
}

// ---------- user-facing policy copy (one source for the sell page, the policy page and the review page) ----------

/** The required checkbox label on every listing (docs/06). Do not reword without trust-safety review. */
export const DECLARATION_TEXT = 'This material is not hazardous waste, universal waste, or regulated chemical waste.';

/** Neutral notice when a listing is held for review. Never accuses the supplier. */
export const REVIEW_NOTICE = 'This listing needs a quick safety review before it goes live. We usually finish within 1 business day.';

/** What suppliers may not list, in plain words, with why. Shown on /policy and as sell-page help. */
export const PROHIBITED_ITEMS = Object.freeze([
  { title: 'Chemicals and solvents', why: 'Leftover or spent chemicals can be listed or characteristic hazardous waste under EPA rules (40 CFR part 261).' },
  { title: 'Drums, totes or containers with unknown contents', why: 'Unknown contents cannot be checked from a photo and may be hazardous.' },
  { title: 'Batteries of any kind', why: 'Batteries, including lithium-ion, are universal waste with special handling rules.' },
  { title: 'Fluorescent lamps and mercury devices', why: 'Lamps, thermostats and switches can contain mercury and are universal waste.' },
  { title: 'Aerosol cans', why: 'Aerosols can be ignitable and are regulated waste in many places.' },
  { title: 'Pesticides', why: 'Pesticides are regulated chemicals, and unused ones can be universal or hazardous waste.' },
  { title: 'Asbestos or materials that may contain it', why: 'Older floor tiles, insulation and ceiling texture may contain asbestos, which cannot be confirmed from a photo.' },
  { title: 'Lead-painted materials', why: 'Lead paint is toxic, and its removal and resale are restricted.' },
  { title: 'Treated wood of unknown treatment', why: 'Creosote, CCA and similar treatments are toxic; many states restrict reuse.' },
  { title: 'Oily or contaminated materials', why: 'Used oil and contaminated material need licensed handling.' },
  { title: 'Medical waste', why: 'Sharps and medical waste are regulated and need licensed disposal.' },
  { title: 'Electronics', why: 'Monitors, circuit boards and other e-waste can contain lead, mercury and other regulated materials.' },
].map(Object.freeze));
