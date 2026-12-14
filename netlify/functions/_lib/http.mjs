// Shared JSON responses for every Circlo function (docs/architecture-plan.md section 5).
// Error body: { "error": code, "message": text }. Every response is no-store and nosniff, because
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

const BASE_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

/** json(200, {…}) -> Response. `extraHeaders` can add e.g. Allow or Retry-After. */
export function json(status, body, extraHeaders = {}) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { ...BASE_HEADERS, ...extraHeaders },
  });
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

/** pgError(err) -> Response. Never returns stack traces, SQL or hints. */
export function pgError(err) {
  const hit = PG[err && err.code];
  if (!hit) return error(500, 'internal_error', 'Something went wrong. Please try again.');
  const [status, code, showMessage] = hit;
  const fixed = {
    forbidden: 'You are not allowed to do that.',
    unauthenticated: 'Please sign in again.',
  }[code];
  const raw = showMessage && err.message ? String(err.message).slice(0, 200) : '';
  return error(status, code, raw || fixed || 'The request could not be completed.');
}
