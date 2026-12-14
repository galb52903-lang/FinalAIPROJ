// POST /api/identify-material (Iris). Sync function, 60 s. Contract: docs/architecture-plan.md section 5 and
// knowledge/software-architect/examples/interface-identify-material.md.
//
// Order: method -> guard (token, role from DB) -> body -> input checks -> business + listing ownership
// -> photos read from Storage with the USER's JWT client (RLS) and sniffed -> daily limit (bump_ai_usage,
// decision 0006; only charged once the request is known to be good) -> Claude -> validation -> hazard RPC
// (fail closed) -> 200. Claude is never trusted: a hazard flag only makes the listing stricter (0004).
//
// Photos go to Claude as base64 bytes read by this function, not as signed URLs: the function can check
// the real file type and size, and no URL to the private bucket leaves Circlo.
import Anthropic from '@anthropic-ai/sdk';
import { json, error, readJson, requireMethod, pgError } from './_lib/http.mjs';
import { buildRequest, validateResponse, pickModel, usageLogLine } from './_lib/identify-schema.mjs';
import { SYSTEM_PROMPT, PROMPT_VERSION } from './_lib/identify-prompt.mjs';

export const BUCKET = 'listing-photos';
export const MAX_PHOTOS = 3;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // a resized 1568 px JPEG is about 0.3 to 1 MB
export const identifyLimit = (verification) => (verification === 'verified' ? 30 : 10); // decision 0006

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$/;

const AI_UNAVAILABLE = 'The AI could not draft this listing right now. Fill in the form yourself, or try again.';
const unavailable = () => error(503, 'ai_unavailable', AI_UNAVAILABLE);

/** Media type from the first bytes, never from the file name. Returns null for anything else. */
export function sniffImage(bytes) {
  const b = bytes;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 12 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF'
    && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

/** Input checks. Returns { value } or { message }. */
export function checkInput(body) {
  const allowed = new Set(['listing_id', 'photo_paths', 'note']);
  if (Object.keys(body).some((k) => !allowed.has(k))) return { message: 'Unknown field in the request.' };
  const { listing_id: listingId, photo_paths: paths, note = '' } = body;
  if (typeof listingId !== 'string' || !UUID.test(listingId)) return { message: 'listing_id must be a UUID.' };
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > MAX_PHOTOS) return { message: `Send 1 to ${MAX_PHOTOS} photo paths.` };
  if (!paths.every((p) => typeof p === 'string' && p.length <= 200)) return { message: 'photo_paths must be strings.' };
  if (new Set(paths).size !== paths.length) return { message: 'photo_paths has a repeated path.' };
  if (note !== null && typeof note !== 'string') return { message: 'note must be text.' };
  if ((note ?? '').length > 500) return { message: 'note must be at most 500 characters.' };
  return { value: { listingId, paths, note: note ?? '' } };
}

/** Every path must be <businessId>/<listingId>/<uuid>.<image ext>. No other folder, no "..". */
export function pathsAllowed(paths, businessId, listingId) {
  const prefix = `${businessId}/${listingId}/`;
  return paths.every((p) => p.startsWith(prefix) && FILE.test(p.slice(prefix.length)));
}

function nextUtcMidnight(now) {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).toISOString();
}

// Claude SDK errors -> one 503 for the user; the log line keeps the cause for the admin.
function claudeErrorKind(err) {
  if (err?.errorCode === 'enforced_spend_limit_reached') return 'spend_limit';
  if (err instanceof Anthropic.RateLimitError) return 'rate_limited';
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return 'auth';
  if (err instanceof Anthropic.BadRequestError) return 'bad_request';
  if (err instanceof Anthropic.InternalServerError) return 'server'; // 5xx incl. 529 overloaded
  if (err instanceof Anthropic.APIConnectionError) return 'connection'; // incl. timeout
  if (err instanceof Anthropic.APIError) return `status_${err.status}`;
  return 'unknown';
}

/**
 * deps (injected in tests):
 *   guard(req, opts)        -> { user:{id, role}, supabase } | { error: Response }   (Kit's _lib/guard.mjs)
 *   createAnthropic(env)    -> client with messages.create(params)
 *   env, now(), log(obj)
 */
export function makeHandler(deps) {
  const { guard, createAnthropic, env = process.env, now = () => Date.now(), log = (o) => console.log(JSON.stringify(o)) } = deps;

  return async function handler(req) {
    const bad = requireMethod(req, 'POST');
    if (bad) return bad;

    const g = await guard(req, { role: 'user' });
    if (g.error) return g.error;
    const db = g.supabase;

    const r = await readJson(req, { maxBytes: 4 * 1024 });
    if (r.error) return r.error;
    const input = checkInput(r.body);
    if (input.message) return error(400, 'bad_request', input.message);
    const { listingId, paths, note } = input.value;

    // The business and its verification come from the database, under RLS, as this user.
    const prof = await db.from('profiles').select('business_id, businesses(verification)').eq('id', g.user.id).maybeSingle();
    if (prof.error) return pgError(prof.error);
    const businessId = prof.data?.business_id;
    if (!businessId) return error(403, 'forbidden', 'Create your business profile before listing materials.');
    if (!pathsAllowed(paths, businessId, listingId)) return error(403, 'forbidden', 'Those photos are not in this listing.');

    const listing = await db.from('listings').select('id, business_id').eq('id', listingId).maybeSingle();
    if (listing.error) return pgError(listing.error);
    if (!listing.data || listing.data.business_id !== businessId) return error(403, 'forbidden', 'You can only identify your own listings.');

    if (!env.ANTHROPIC_API_KEY) {
      log({ fn: 'identify-material', event: 'config', outcome: 'no_api_key' });
      return unavailable();
    }

    // Read the photos as this user (storage RLS: own business folder) and check what they really are.
    const images = [];
    for (const path of paths) {
      const { data, error: e } = await db.storage.from(BUCKET).download(path);
      if (e || !data) return error(404, 'not_found', 'A photo could not be found. Upload it again.');
      if (data.size > MAX_PHOTO_BYTES) return error(400, 'bad_request', 'A photo is too large. Upload it again from the app.');
      const bytes = new Uint8Array(await data.arrayBuffer());
      const mediaType = sniffImage(bytes);
      if (!mediaType) return error(400, 'bad_request', 'A file is not a JPEG, PNG or WebP photo.');
      images.push({ media_type: mediaType, data: Buffer.from(bytes).toString('base64') });
    }

    // Daily limit (decision 0006). Charged only now, so bad requests never use up the allowance.
    const bump = await db.rpc('bump_ai_usage', { p_kind: 'identify' });
    if (bump.error) return pgError(bump.error);
    const limit = identifyLimit(prof.data?.businesses?.verification);
    if (Number(bump.data) > limit) {
      const resetsAt = nextUtcMidnight(now());
      return json(429, {
        error: 'rate_limited',
        message: `You have used today's ${limit} AI drafts. Fill in the form yourself, or try again tomorrow.`,
        resets_at: resetsAt,
      }, { 'retry-after': String(Math.max(1, Math.ceil((Date.parse(resetsAt) - now()) / 1000))) });
    }

    const model = pickModel(env); // CIRCLO_VISION_MODEL if allowed, else claude-sonnet-5-5 (docs/02)
    const started = now();
    let res;
    try {
      res = await createAnthropic(env).messages.create(buildRequest({ model, systemPrompt: SYSTEM_PROMPT, images, note }));
    } catch (err) {
      const kind = claudeErrorKind(err);
      log({ fn: 'identify-material', event: 'claude_call', model, prompt_version: PROMPT_VERSION, outcome: `error_${kind}`, ms: now() - started });
      return unavailable();
    }

    const v = validateResponse(res);
    log(usageLogLine({ model, promptVersion: PROMPT_VERSION, res, outcome: v.ok ? (v.draft.hazard_flag ? 'ok_hazard' : 'ok') : v.kind, ms: now() - started }));
    if (!v.ok) return unavailable();

    // Hazard: raise the flag in the database before the draft is returned, as this user (decision 0004).
    // The reason goes to audit_log for the reviewer and is never sent to the browser. Fail closed.
    if (v.draft.hazard_flag) {
      const f = await db.rpc('flag_listing_hazard', { p_listing_id: listingId, p_reason: v.hazardReason });
      if (f.error) return pgError(f.error); // 42501 (not found / not yours) -> 403
    }

    return json(200, { draft: v.draft, status: v.status, lowConfidence: v.lowConfidence });
  };
}

// Production wiring. guard.mjs is Kit's; imported lazily so this module loads in tests without it.
let realHandler;
export default async function identifyMaterial(req, context) {
  if (!realHandler) {
    const { guard } = await import('./_lib/guard.mjs');
    realHandler = makeHandler({
      guard,
      // timeout 25 s with 1 retry keeps the worst case under Netlify's 60 s synchronous limit.
      createAnthropic: (env) => new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 25_000, maxRetries: 1 }),
    });
  }
  return realHandler(req, context);
}
