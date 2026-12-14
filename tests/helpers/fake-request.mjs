// Helpers for function tests (Kit). Build Requests and read Responses without a network.
//   const res = await handler(makeRequest('/api/match', { body: { need_id }, token: tokenFor('u1') }));
//   const { status, body } = await readResponse(res);

export const ORIGIN = 'https://circlo.test';

/** A request as Netlify would pass it. `token` becomes `Authorization: Bearer <token>`. */
export function makeRequest(path, { method = 'POST', body, token, headers = {}, rawBody } = {}) {
  const h = new Headers(headers);
  if (token) h.set('authorization', `Bearer ${token}`);
  let payload;
  if (rawBody !== undefined) payload = rawBody;
  else if (body !== undefined && method !== 'GET' && method !== 'HEAD') {
    payload = JSON.stringify(body);
    if (!h.has('content-type')) h.set('content-type', 'application/json');
  }
  return new Request(new URL(path, ORIGIN), { method, headers: h, body: payload });
}

/** { status, body, headers } where body is parsed JSON (or the raw text if it is not JSON, or null if empty). */
export async function readResponse(res) {
  const text = await res.text();
  let body = null;
  if (text) { try { body = JSON.parse(text); } catch { body = text; } }
  return { status: res.status, body, headers: res.headers };
}

/** An unsigned JWT-shaped string, only for tests that never verify the signature (the fakes look tokens up). */
export function fakeJwt(claims = {}, { expiresInSeconds = 3600, now = Math.floor(Date.now() / 1000) } = {}) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const payload = { aud: 'authenticated', role: 'authenticated', iat: now, exp: now + expiresInSeconds, ...claims };
  return `${b64({ alg: 'ES256', typ: 'JWT' })}.${b64(payload)}.fake-signature`;
}

/** Assert the shared error shape { error, message }. Returns the parsed body. */
export async function expectError(res, status, code) {
  const { status: s, body } = await readResponse(res);
  if (s !== status) throw new Error(`expected status ${status}, got ${s}: ${JSON.stringify(body)}`);
  if (body?.error !== code || typeof body?.message !== 'string') throw new Error(`expected { error: '${code}', message }, got ${JSON.stringify(body)}`);
  return body;
}
