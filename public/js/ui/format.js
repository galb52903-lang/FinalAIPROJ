// Marketplace formatters, validation and error copy (Wren). Pure functions only: no DOM, no network,
// so every line here is covered by tests/unit/format.test.mjs under node --test.
// Plan names (docs/architecture-plan.md section 4): money, qty, miles, relativeTime, co2e.
// The rest are helpers the marketplace pages share.

// ---------- vocabulary ----------

/** Material categories. Values match the AI schema enum (docs/02). Labels are what people read. */
export const CATEGORIES = Object.freeze([
  { value: 'wood', label: 'Wood' },
  { value: 'metal', label: 'Metal' },
  { value: 'plastic', label: 'Plastic' },
  { value: 'paper_cardboard', label: 'Paper and cardboard' },
  { value: 'construction', label: 'Construction material' },
  { value: 'other', label: 'Other' },
]);

/** Condition doubles as the grade (there is no separate grade column). */
export const CONDITIONS = Object.freeze([
  { value: 'new', label: 'New' },
  { value: 'like_new', label: 'Like new' },
  { value: 'used_good', label: 'Used, good' },
  { value: 'used_fair', label: 'Used, fair' },
  { value: 'scrap', label: 'Scrap' },
]);

/** Units from the AI schema enum. `one` is the singular used in "per pallet". */
export const UNITS = Object.freeze([
  { value: 'pieces', label: 'pieces', one: 'piece' },
  { value: 'pallets', label: 'pallets', one: 'pallet' },
  { value: 'lbs', label: 'lbs', one: 'lb' },
  { value: 'short_tons', label: 'short tons', one: 'short ton' },
  { value: 'cubic_yards', label: 'cubic yards', one: 'cubic yard' },
  { value: 'linear_ft', label: 'linear ft', one: 'linear ft' },
  { value: 'sq_ft', label: 'sq ft', one: 'sq ft' },
  { value: 'each', label: 'each', one: 'each' },
]);

export const DISTANCES = Object.freeze([
  { value: '10', label: 'Within 10 miles' },
  { value: '25', label: 'Within 25 miles' },
  { value: '50', label: 'Within 50 miles' },
  { value: '100', label: 'Within 100 miles' },
  { value: '250', label: 'Within 250 miles' },
  { value: '', label: 'Any distance' },
]);

const byValue = (list) => new Map(list.map((x) => [x.value, x]));
const CATEGORY_MAP = byValue(CATEGORIES);
const CONDITION_MAP = byValue(CONDITIONS);
const UNIT_MAP = byValue(UNITS);

const humanize = (s) => {
  const t = String(s ?? '').replace(/_/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : '';
};

export const categoryLabel = (v) => CATEGORY_MAP.get(v)?.label ?? (humanize(v) || 'Other');
export const conditionLabel = (v) => CONDITION_MAP.get(v)?.label ?? (humanize(v) || 'Not stated');

/** "pallets" for 120, "pallet" for 1. Unknown units are shown as typed (seed data uses "each"). */
export function unitLabel(unit, n) {
  const u = UNIT_MAP.get(unit);
  if (!u) return String(unit ?? '').replace(/_/g, ' ');
  return Number(n) === 1 ? u.one : u.label;
}
const unitOne = (unit) => UNIT_MAP.get(unit)?.one ?? String(unit ?? '').replace(/_/g, ' ');

// ---------- numbers ----------

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

/** 1200 -> "1,200"; 2.5 -> "2.5"; at most 2 decimals. */
export function formatNumber(n) {
  if (!isNum(n)) return '';
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/**
 * Reads what a person typed. "" -> null (left empty). "1,200" -> 1200. "$4.50" -> 4.5.
 * Anything that is not a plain number -> NaN, so callers can show an error.
 */
export function parseNumber(text) {
  if (text === null || text === undefined) return null;
  if (typeof text === 'number') return Number.isFinite(text) ? text : NaN;
  const t = String(text).trim().replace(/^\$/, '').replace(/,/g, '');
  if (t === '') return null;
  if (!/^-?\d*\.?\d+$|^-?\d+\.$/.test(t)) return NaN;
  return Number(t);
}

// ---------- display formatters (plan names) ----------

/**
 * Price with its unit. money(4.5, 'per pallet') -> "$4.50 per pallet"; money(0) -> "Free";
 * money(null) -> "Ask for a price". A bare quantity unit ("pallets") becomes "per pallet".
 */
export function money(n, unit) {
  if (n === null || n === undefined || n === '' || !isNum(Number(n))) return 'Ask for a price';
  const value = Number(n);
  if (value === 0) return 'Free';
  const text = Number.isInteger(value)
    ? `$${value.toLocaleString('en-US')}`
    : `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (!unit) return text;
  const u = String(unit).trim();
  return /^per\s/i.test(u) ? `${text} ${u}` : `${text} per ${unitOne(u)}`;
}

/** qty(120, 'pallets') -> "120 pallets"; qty(1, 'pallets') -> "1 pallet". */
export function qty(n, unit) {
  if (!isNum(Number(n)) || n === null || n === '') return '';
  const value = Number(n);
  const u = unitLabel(unit, value);
  return u ? `${formatNumber(value)} ${u}` : formatNumber(value);
}

/** Straight-line distance for people: "Less than 1 mile away", "1 mile away", "4 miles away". */
export function miles(n) {
  if (!isNum(Number(n)) || n === null || n === '') return '';
  const value = Number(n);
  if (value < 1) return 'Less than 1 mile away';
  const r = Math.round(value);
  return r === 1 ? '1 mile away' : `${r} miles away`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Dec 14" (or "Dec 14, 2025" when not this year). Local time. */
export function shortDate(date, now = new Date()) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const base = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === new Date(now).getFullYear() ? base : `${base}, ${d.getFullYear()}`;
}

/** "10:42 AM". Used for "Showing results from 10:42 AM". */
export function timeOfDay(date) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/** "Just now", "5 min ago", "3 h ago", "Yesterday", "4 days ago", then "Dec 2". */
export function relativeTime(date, now = new Date()) {
  const d = new Date(date);
  const n = new Date(now);
  if (Number.isNaN(d.getTime()) || Number.isNaN(n.getTime())) return '';
  const sec = Math.round((n.getTime() - d.getTime()) / 1000);
  if (sec < 45) return 'Just now'; // also covers a clock a little ahead of the server
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return shortDate(d, n);
}

/** The CO2e line. Always an estimate (HIG skill wording). Same rounding as the co2eChip. */
export function co2e(t) {
  if (!isNum(t)) return '';
  const n = t >= 10 ? t.toFixed(0) : t >= 1 ? t.toFixed(1) : t.toFixed(2);
  return `≈ ${n} t CO2e avoided (estimate)`;
}

// ---------- statuses ----------

const STATUS = {
  published: { label: 'Live', tone: 'success', icon: 'check', hint: 'Buyers can see this listing.' },
  pending_review: { label: 'In review', tone: 'warning', icon: 'alert', hint: 'This listing needs a quick safety review before it goes live. We usually finish within 1 business day.' },
  draft: { label: 'Draft', tone: 'neutral', icon: 'tag', hint: 'Only you can see this. Finish it to publish.' },
  rejected: { label: 'Not approved', tone: 'danger', icon: 'alert', hint: 'A reviewer could not approve this listing. You can edit it and publish again.' },
  sold: { label: 'Sold', tone: 'neutral', icon: 'check', hint: 'Marked as sold. It no longer shows in search.' },
  expired: { label: 'Expired', tone: 'neutral', icon: 'tag', hint: 'This listing ran out of time. Edit it to publish again.' },
};
export function statusInfo(status) {
  return STATUS[status] ?? { label: humanize(status) || 'Unknown', tone: 'neutral', icon: 'tag', hint: '' };
}

// ---------- needs ----------

export const needTitle = (need) => `${categoryLabel(need?.category)}${need?.subtype ? ` (${need.subtype})` : ''}`;

/** "50 to 200 pallets, within 25 miles, up to $500, by Jan 5" */
export function needSummary(need, now = new Date()) {
  if (!need) return '';
  const parts = [];
  const min = isNum(Number(need.qty_min)) && need.qty_min !== null ? Number(need.qty_min) : null;
  const max = isNum(Number(need.qty_max)) && need.qty_max !== null ? Number(need.qty_max) : null;
  const unit = need.unit;
  if (min !== null && max !== null) parts.push(`${formatNumber(min)} to ${qty(max, unit)}`);
  else if (min !== null) parts.push(`At least ${qty(min, unit)}`);
  else if (max !== null) parts.push(`Up to ${qty(max, unit)}`);
  if (need.max_distance_mi !== null && need.max_distance_mi !== undefined && isNum(Number(need.max_distance_mi))) {
    parts.push(`within ${formatNumber(Number(need.max_distance_mi))} miles`);
  }
  if (need.budget !== null && need.budget !== undefined && isNum(Number(need.budget))) {
    parts.push(`up to ${money(Number(need.budget))}`);
  }
  if (need.wanted_by) { const d = shortDate(need.wanted_by, now); if (d) parts.push(`by ${d}`); }
  return parts.length ? parts.join(', ') : 'Any quantity, any distance';
}

// ---------- browse helpers ----------

/** Alt text for a listing photo: the title, then the first sentence of the description. */
export function photoAlt(listing, index = 0, total = 1) {
  const title = String(listing?.title ?? 'Material').trim();
  const first = String(listing?.description ?? '').trim().split(/(?<=[.!?])\s/)[0] ?? '';
  const detail = first && first.length <= 140 ? ` ${first}` : '';
  const which = total > 1 ? ` (photo ${index + 1} of ${total})` : '';
  return `${title}${which}.${detail}`.replace(/\.\s*\./g, '.').trim();
}

/** Keep only listings with at least `minQty` units (and the same unit when one is chosen). */
export function filterByQuantity(rows, { minQty, unit } = {}) {
  const min = isNum(minQty) ? minQty : null;
  return rows.filter((r) => {
    if (unit && r.unit !== unit) return false;
    if (min !== null && !(Number(r.quantity) >= min)) return false;
    return true;
  });
}

/**
 * Adds `miles` to each row that has coordinates, then sorts. With an origin: nearest first, rows
 * without coordinates last. Without one: the order given (newest first). Rows farther than radiusMi are dropped
 * (the database only filters by a rough box).
 */
export function rankByDistance(rows, origin, radiusMi, distance) {
  const out = rows.map((r) => {
    const ok = origin && isNum(Number(r.lat)) && isNum(Number(r.lon)) && r.lat !== null && r.lon !== null;
    return { ...r, miles: ok ? distance(origin, { lat: Number(r.lat), lon: Number(r.lon) }) : null };
  });
  const kept = radiusMi > 0 && origin ? out.filter((r) => r.miles === null || r.miles <= radiusMi) : out;
  if (!origin) return kept;
  return kept.map((r, i) => ({ r, i })).sort((a, b) => {
    if (a.r.miles === null && b.r.miles === null) return a.i - b.i;
    if (a.r.miles === null) return 1;
    if (b.r.miles === null) return -1;
    return a.r.miles - b.r.miles || a.i - b.i;
  }).map((x) => x.r);
}

// ---------- validation ----------

const TEXT = (v) => String(v ?? '').trim();

/**
 * Create-listing form. v: { title, category, subtype, description, condition, quantity, unit, weight, price, free,
 * location, declared }. Strings in, numbers out. `publish: true` also requires the safety declaration.
 * Returns { ok, errors: { field: message }, values }.
 */
export function validateListing(v = {}, { publish = false } = {}) {
  const errors = {};
  const title = TEXT(v.title);
  if (title.length < 3) errors.title = 'Enter a title of at least 3 characters.';
  else if (title.length > 120) errors.title = 'Keep the title to 120 characters or fewer.';
  const category = TEXT(v.category);
  if (!CATEGORY_MAP.has(category)) errors.category = 'Choose a material.';
  const subtype = TEXT(v.subtype);
  if (subtype.length > 60) errors.subtype = 'Keep this to 60 characters or fewer.';
  const description = TEXT(v.description);
  if (description.length > 4000) errors.description = 'Keep the description to 4,000 characters or fewer.';
  const condition = TEXT(v.condition);
  const quantity = parseNumber(v.quantity);
  if (quantity === null || Number.isNaN(quantity) || quantity <= 0) errors.quantity = 'Enter a quantity greater than 0.';
  const unit = TEXT(v.unit);
  if (!unit) errors.unit = 'Choose a unit.';
  const weight = parseNumber(v.weight);
  if (Number.isNaN(weight) || (weight !== null && weight < 0)) errors.weight = 'Enter a weight of 0 or more, or leave it empty.';
  let price = null;
  if (v.free) price = 0;
  else {
    price = parseNumber(v.price);
    if (price === null) errors.price = 'Enter a price, or choose Free.';
    else if (Number.isNaN(price) || price < 0) errors.price = 'Enter a price of 0 or more.';
  }
  const location = TEXT(v.location);
  if (!location) errors.location = 'Enter a city or ZIP for pickup.';
  if (publish && !v.declared) errors.declared = 'Confirm this to publish your listing.';
  return {
    ok: Object.keys(errors).length === 0,
    errors,
    values: {
      title, category, subtype: subtype || null, description: description || null, condition: condition || null,
      quantity: Number.isFinite(quantity) ? quantity : null, unit,
      weight_lbs: Number.isFinite(weight) ? weight : null,
      price: Number.isFinite(price) ? price : null,
      price_unit: unit ? `per ${unitOne(unit)}` : null,
      location,
    },
  };
}

/** Post-a-need form. Returns { ok, errors, values } where values are the columns the database takes. */
export function validateNeed(v = {}) {
  const errors = {};
  const category = TEXT(v.category);
  if (!CATEGORY_MAP.has(category)) errors.category = 'Choose a material.';
  const subtype = TEXT(v.subtype);
  if (subtype.length > 60) errors.subtype = 'Keep this to 60 characters or fewer.';
  const min = parseNumber(v.qty_min);
  const max = parseNumber(v.qty_max);
  if (Number.isNaN(min) || (min !== null && min < 0)) errors.qty_min = 'Enter 0 or more, or leave it empty.';
  if (Number.isNaN(max) || (max !== null && max < 0)) errors.qty_max = 'Enter 0 or more, or leave it empty.';
  if (!errors.qty_min && !errors.qty_max && min !== null && max !== null && max < min) errors.qty_max = 'The most you want can’t be less than the least.';
  const unit = TEXT(v.unit);
  if ((min !== null || max !== null) && !unit) errors.unit = 'Choose a unit for the quantity.';
  const dist = parseNumber(v.max_distance_mi);
  if (Number.isNaN(dist) || (dist !== null && (dist < 1 || dist > 500))) errors.max_distance_mi = 'Enter a distance from 1 to 500 miles, or leave it empty.';
  const budget = parseNumber(v.budget);
  if (Number.isNaN(budget) || (budget !== null && budget < 0)) errors.budget = 'Enter a budget of 0 or more, or leave it empty.';
  const wanted = TEXT(v.wanted_by);
  if (wanted && !/^\d{4}-\d{2}-\d{2}$/.test(wanted)) errors.wanted_by = 'Choose a date.';
  return {
    ok: Object.keys(errors).length === 0,
    errors,
    values: {
      category, subtype: subtype || null,
      qty_min: Number.isFinite(min) ? min : null, qty_max: Number.isFinite(max) ? max : null,
      unit: unit || null,
      max_distance_mi: Number.isFinite(dist) ? dist : null,
      budget: Number.isFinite(budget) ? budget : null,
      wanted_by: wanted || null,
    },
  };
}

export const MESSAGE_MAX = 2000;

/** Returns { ok, text, error }. The database checks the same 1 to 2,000 characters. */
export function validateMessage(body) {
  const text = TEXT(body);
  if (!text) return { ok: false, text, error: 'Write a message first.' };
  if (text.length > MESSAGE_MAX) return { ok: false, text, error: `Messages can be up to 2,000 characters. Yours is ${text.length.toLocaleString('en-US')}.` };
  return { ok: true, text, error: null };
}

// ---------- error copy ----------

export const COPY = Object.freeze({
  offline: 'You’re offline. Reconnect and try again.',
  generic: 'Something went wrong. Try again.',
  sessionEnded: 'Your session ended. Log in again.',
  noAccess: 'You don’t have access to this.',
  notFound: 'We couldn’t find that. It may have been removed.',
  listingLimit: 'New accounts can list up to 5 materials a day, and you’ve reached today’s limit. Try again tomorrow.',
  conversationLimit: 'You’ve started the most new conversations allowed today. Try again tomorrow, or reply in a conversation you already have.',
  dailyLimit: 'You’ve reached today’s limit for this. Try again tomorrow.',
  needsLocation: 'Add a ZIP code to your business so we can measure distance.',
  noBusiness: 'Add your business first, then try again.',
  filesNotRemoved: 'We’re still removing your photos, so your account is still here. Try again.',
  adminAccount: 'Admin accounts can’t be deleted here. Contact the Circlo team.',
});

const OFFLINE_RE = /failed to fetch|networkerror|network request failed|load failed|offline/i;
export function isOfflineError(err, online = globalThis.navigator?.onLine) {
  if (online === false) return true;
  if (!err) return false;
  return err.code === 'offline' || (err.name === 'TypeError' && OFFLINE_RE.test(String(err.message))) || (!err.code && OFFLINE_RE.test(String(err.message)));
}

/**
 * Turns a data-layer error (js/data/*.js: Error with .code = Postgres code) into one plain sentence.
 * context: 'publish' | 'listing' | 'conversation' | 'message' | 'need' | 'account' | 'generic'.
 */
export function dataErrorMessage(err, context = 'generic', { online } = {}) {
  if (isOfflineError(err, online)) return COPY.offline;
  const code = String(err?.code ?? '');
  const message = String(err?.message ?? '');
  if (code === '54000') {
    if (/^listing_limit_new_account/.test(message)) return COPY.listingLimit;
    if (context === 'conversation') return COPY.conversationLimit;
    return COPY.dailyLimit;
  }
  if (code === '42501') {
    if (/add your business|no business/i.test(message)) return COPY.noBusiness;
    if (context === 'account') return COPY.adminAccount;
    if (context === 'publish' || context === 'listing') return 'You can’t change this listing. Log in with the business that owns it.';
    return COPY.noAccess;
  }
  if (code === '23514') {
    if (context === 'publish') return 'Some details didn’t pass our checks. Check the title, quantity and the safety box, then try again.';
    if (context === 'message') return 'Messages can be 1 to 2,000 characters.';
    return 'Some details didn’t pass our checks. Check them and try again.';
  }
  if (code === '23505') return context === 'conversation' ? COPY.generic : 'That already exists.';
  if (code === 'P0002') return COPY.notFound;
  if (code === '55000') return COPY.filesNotRemoved;
  if (code === '28000') return COPY.sessionEnded;
  if (code === 'PGRST301' || /jwt expired/i.test(message)) return COPY.sessionEnded;
  return COPY.generic;
}

/** Same for ApiError from api.js ({ status, code, body }). context: 'match' | 'identify' | 'generic'. */
export function apiErrorMessage(err, context = 'generic', { online } = {}) {
  if (isOfflineError(err, online)) return COPY.offline;
  const status = Number(err?.status ?? 0);
  const code = String(err?.code ?? err?.body?.error ?? '');
  if (code === 'needs_location') return COPY.needsLocation;
  if (status === 401) return COPY.sessionEnded;
  if (status === 403) return COPY.noAccess;
  if (status === 404) return context === 'match' ? 'We couldn’t find that need. It may have been deleted.' : COPY.notFound;
  if (status === 429) return 'Too many requests. Wait a minute and try again.';
  if (status === 502 || status === 503) return context === 'match' ? 'Matching isn’t available right now. Try again in a minute.' : 'A service we rely on isn’t responding. Try again in a minute.';
  return COPY.generic;
}

export const isNeedsLocation = (err) => String(err?.code ?? err?.body?.error ?? '') === 'needs_location';

/**
 * identifyMaterial() result -> what the create flow shows.
 * { kind: 'ok' | 'limit' | 'busy', message, hazard }. Limit copy names the real number (10, or 30 for verified businesses).
 */
export function identifyOutcome(result, { verified = false } = {}) {
  if (result && result.status === 'ok') {
    return { kind: 'ok', message: '', hazard: result.reviewStatus === 'pending_review' || result.draft?.hazard_flag === true };
  }
  const limit = verified ? 30 : 10;
  if (result && result.status === 'rate_limited') {
    return { kind: 'limit', message: `You’ve used today’s ${limit} AI identifications. Fill in the details yourself, or try again tomorrow.`, hazard: false };
  }
  return { kind: 'busy', message: 'AI is busy right now. Fill in the details yourself, or try again.', hazard: false };
}

/** Maps the AI's uncertain_fields names to the form's field keys. */
const UNCERTAIN_TO_FORM = {
  category: 'category', subtype: 'subtype', title: 'title', description: 'description', condition: 'condition',
  estimated_quantity: 'quantity', quantity_unit: 'unit', estimated_weight_lbs: 'weight', warm_material: 'warm_material',
};
export function uncertainFormFields(list) {
  return new Set((Array.isArray(list) ? list : []).map((k) => UNCERTAIN_TO_FORM[k]).filter(Boolean));
}

/** The draft from identifyMaterial() as form values (strings, as people type them). Never invents a price. */
export function draftToForm(draft = {}) {
  const category = CATEGORY_MAP.has(draft.category) ? draft.category : 'other';
  const condition = CONDITION_MAP.has(draft.condition) ? draft.condition : '';
  const unit = UNIT_MAP.has(draft.quantity_unit) ? draft.quantity_unit : '';
  const q = Number(draft.estimated_quantity);
  const w = Number(draft.estimated_weight_lbs);
  return {
    title: TEXT(draft.title), category, subtype: TEXT(draft.subtype), description: TEXT(draft.description), condition,
    quantity: Number.isFinite(q) && q > 0 ? String(q) : '', unit,
    weight: Number.isFinite(w) && w > 0 ? String(w) : '',
    warm_material: draft.warm_material && draft.warm_material !== 'none' ? String(draft.warm_material) : '',
  };
}

// ---------- places (browse) ----------

/** "33139" or "Miami Beach" -> trimmed, collapsed whitespace; null when too short to look up (2 to 100 characters). */
export function normalizePlace(text) {
  const t = String(text ?? '').trim().replace(/\s+/g, ' ');
  return t.length >= 2 && t.length <= 100 ? t : null;
}

// ---------- contact links (database text must never shape a link) ----------

/** "mailto:" link for a plain address, or null (show it as text). Refuses ? & < > and anything not shaped like name@host.tld. */
export function safeMailto(email) {
  const e = String(email ?? '').trim();
  if (!e || e.length > 254 || /[?&<>\s,;"'#%\\]/.test(e)) return null;
  if (!/^[^@]+@[^@]+\.[^@]+$/.test(e)) return null;
  return `mailto:${encodeURI(e)}`;
}

/** "tel:" link, only when the text is digits, spaces and + ( ) . - (7 to 25 characters); otherwise null. */
export function safeTel(phone) {
  const p = String(phone ?? '').trim();
  if (!/^[0-9 +().-]{7,25}$/.test(p)) return null;
  const digits = p.replace(/[^0-9+]/g, '');
  return digits.replace(/\d/g, '').length > 1 || /\+/.test(digits.slice(1)) ? null : `tel:${digits}`;
}
