// Shared JSON and SSE responses for every Circlo function (docs/architecture-plan.md section 5).
// Error body: { "error": code, "message": text }. Error messages are fixed text and never echo the request input.
// public/_headers does not apply to function responses (knowledge/netlify-engineer/docs/env-secrets-headers.md).

export const STATUS = Object.freeze({
  bad_request: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  method_not_allowed: 405,
  conflict: 409,
  rate_limited: 429,
  internal_error: 500,
  upstream_error: 502,
  unavailable: 503,
});

// Security headers on every function response (public/_headers does not apply to functions).
// Deliberately no access-control-allow-* headers: the app is same-origin (/api/* redirect).
export const SECURITY_HEADERS = Object.freeze({
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
  'strict-transport-security': 'max-age=31536000',
});

const JSON_TYPE = 'application/json; charset=utf-8';
const STREAM_TYPE = 'text/event-stream; charset=utf-8';

// Helper-owned headers win over caller extras, so a caller cannot weaken them or add CORS by accident.
function headersFor(contentType, extra) {
  const h = { ...extra };
  for (const k of Object.keys(h)) {
    const l = k.toLowerCase();
    if (l in SECURITY_HEADERS || l === 'content-type' || l.startsWith('access-control-')) delete h[k];
  }
  return { ...h, ...SECURITY_HEADERS, 'content-type': contentType };
}

/** json(200, {…}) -> Response. `extraHeaders` can add e.g. Allow or Retry-After. */
export function json(status, body, extraHeaders = {}) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: headersFor(JSON_TYPE, extraHeaders),
  });
}

/** stream(readableStream) -> 200 text/event-stream Response with the same security headers. */
export function stream(body, extraHeaders = {}) {
  return new Response(body, { status: 200, headers: headersFor(STREAM_TYPE, { ...extraHeaders, 'x-accel-buffering': 'no' }) });
}

/** error(404, 'not_found', 'No such need.') -> Response with { error, message }. */
export function error(status, code, message, extraHeaders = {}) {
  return json(status, { error: code, message: String(message ?? '') }, extraHeaders);
}

/**
 * Read a JSON object body with a size cap (default 64 KB).
 * Returns { body } on success or { error: Response } (400 bad_request, 413-like cases use 400 too).
 * Usage: const r = await readJson(req); if (r.error) return r.error;
 */
export async function readJson(req, { maxBytes = 64 * 1024 } = {}) {
  const tooBig = () => ({ error: error(400, 'bad_request', `Request body must be at most ${maxBytes} bytes.`) });
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return tooBig();
  let text = '';
  if (req.body) {
    const reader = req.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return tooBig();
      }
      chunks.push(value);
    }
    text = new TextDecoder().decode(Buffer.concat(chunks));
  }
  if (!text.trim()) return { error: error(400, 'bad_request', 'A JSON body is required.') };
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return { error: error(400, 'bad_request', 'The request body is not valid JSON.') };
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { error: error(400, 'bad_request', 'The request body must be a JSON object.') };
  }
  return { body };
}

/**
 * requireMethod(req, 'POST') or requireMethod(req, ['GET','POST']).
 * Returns null when allowed, else a 405 Response with an Allow header.
 */
export function requireMethod(req, allowed) {
  const list = (Array.isArray(allowed) ? allowed : [allowed]).map((m) => m.toUpperCase());
  if (list.includes(req.method.toUpperCase())) return null;
  return error(405, 'method_not_allowed', `Use ${list.join(' or ')} for this endpoint.`, { allow: list.join(', ') });
}

// Postgres code -> [status, error code, show the database message?]. Only messages raised on purpose by our
// RPCs (limits, conflicts, validation) are shown, trimmed; permission and unknown errors get a fixed text.
const PG = {
  '42501': [403, 'forbidden', false],
  '28000': [401, 'unauthenticated', false],
  '54000': [429, 'rate_limited', true],
  P0002: [409, 'conflict', true],
  '22023': [400, 'bad_request', true],
};

// Messages Circlo's own migrations raise on purpose (see supabase/migrations). Anything else is hidden.
const SAFE_PG_PREFIX = new RegExp('^(' + [
  'report_', 'listing_limit_', 'storage_files_remain', 'geocode_out_of_bounds', 'not allowed',
  'daily limit', 'monthly limit', 'sign in required', 'proposal ', 'listing is not', 'listing not available',
  'decision must', 'no such business', 'this is your own listing', 'you already belong', 'add your business',
  'only a reviewer', 'role and business', 'super admin accounts',
].join('|') + ')', 'i');

/** pgError(err) -> Response. Never returns stack traces, SQL or hints. */
export function pgError(err) {
  const hit = PG[err && err.code];
  if (!hit) return error(500, 'internal_error', 'Something went wrong. Please try again.');
  const [status, code, showMessage] = hit;
  const fixed = {
    forbidden: 'You are not allowed to do that.',
    unauthenticated: 'Please sign in again.',
  }[code];
  // Show the database text only for messages Circlo's own RPCs raise on purpose (Postgres's built-in
  // functions also use 22023 and 54000, and their text must not reach users).
  const msg = showMessage && err.message ? String(err.message) : '';
  const raw = SAFE_PG_PREFIX.test(msg) ? msg.slice(0, 200) : '';
  return error(status, code, raw || fixed || 'The request could not be completed.');
}
