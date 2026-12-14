// Fetch for Circlo's Netlify Functions (/api/*), with the user's access token as a bearer token.
// The function verifies the token and reads the role from the database; nothing here is trusted.
import { accessToken as defaultAccessToken } from './auth.js';

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'error', body = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

const DEFAULT_MESSAGE = {
  400: 'That request wasn’t valid. Check it and try again.',
  401: 'Your session ended. Log in again.',
  403: 'You can’t do that with this account.',
  404: 'We couldn’t find that.',
  409: 'That changed while you were working. Reload and try again.',
  429: 'Too many requests. Try again later.',
  502: 'A service we rely on isn’t responding. Try again in a minute.',
  503: 'This feature is switched off right now.',
};
const CODE_BY_STATUS = { 400: 'bad_request', 401: 'unauthenticated', 403: 'forbidden', 404: 'not_found', 405: 'method_not_allowed', 409: 'conflict', 429: 'rate_limited', 502: 'upstream_error', 503: 'unavailable' };

export const OFFLINE_API_MESSAGE = 'You’re offline. Connect and try again.';

// Only same-origin /api/<name> paths: the token must never be sent to another host.
const API_PATH = /^\/api\/[a-z0-9-]+$/;

// `raw: true` returns the Response (for the agent-chat event stream) once the status is known to be 2xx.
export function makeApi({
  accessToken = defaultAccessToken,
  fetchFn = (...a) => globalThis.fetch(...a),
  isOnline = () => globalThis.navigator?.onLine !== false,
} = {}) {
  async function apiFetch(path, { method = 'POST', body, signal, minTtlSeconds = 60, raw = false } = {}) {
    if (!API_PATH.test(path)) throw new TypeError(`apiFetch only calls /api/<name> paths, got ${path}`);
    if (!isOnline()) throw new ApiError(OFFLINE_API_MESSAGE, { code: 'offline' });

    const send = async (ttl) => {
      const token = await accessToken({ minTtlSeconds: ttl });
      if (!token) throw new ApiError(DEFAULT_MESSAGE[401], { status: 401, code: 'unauthenticated' });
      const headers = { authorization: `Bearer ${token}`, accept: 'application/json' };
      const init = { method, headers, signal, cache: 'no-store' };
      if (body !== undefined && method !== 'GET') {
        headers['content-type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      try {
        return await fetchFn(path, init);
      } catch (err) {
        if (err?.name === 'AbortError') throw err;
        throw new ApiError(OFFLINE_API_MESSAGE, { code: 'offline' });
      }
    };

    let res = await send(minTtlSeconds);
    // One retry with a forced refresh when the server says the token is no good.
    if (res.status === 401) res = await send(Number.MAX_SAFE_INTEGER);

    if (res.ok) {
      if (raw) return res;
      const text = await res.text();
      return text ? JSON.parse(text) : null; // 202 from the background function has no body
    }

    let data = null;
    try { data = await res.json(); } catch { /* not JSON */ }
    throw new ApiError(data?.message ?? DEFAULT_MESSAGE[res.status] ?? 'Something went wrong. Try again.', {
      status: res.status,
      code: data?.error ?? CODE_BY_STATUS[res.status] ?? 'error',
      body: data,
    });
  }
  return { apiFetch };
}

const app = makeApi();

// Setup mode (no Supabase settings at build time): answer from the demo stand-ins in js/demo/api.js.
let demo;
async function demoMode() {
  if (demo === undefined) {
    try { const c = await import('../config.js'); demo = !c.SUPABASE_URL || !c.SUPABASE_PUBLISHABLE_KEY; } catch { demo = false; }
  }
  return demo;
}

export async function apiFetch(path, opts) {
  if (await demoMode()) return (await import('./demo/api.js')).demoApiFetch(path, opts, ApiError);
  return app.apiFetch(path, opts);
}
