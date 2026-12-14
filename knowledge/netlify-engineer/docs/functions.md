# Netlify Functions: types and limits

> Sources: https://docs.netlify.com/build/functions/overview/ · https://docs.netlify.com/build/functions/configuration/ · https://docs.netlify.com/build/functions/background-functions/ · https://docs.netlify.com/build/functions/scheduled-functions/ · Retrieved 2026-12-14

## Limits (default deployment options)

| Item | Limit |
| --- | --- |
| Memory | 1024 MB |
| Synchronous execution | **60 s** |
| Scheduled execution | **30 s** |
| Background execution | **15 min** |
| Buffered request/response payload | **6 MB** (binary is base64-encoded at about +30%, so about **4.5 MB** of image) |
| Streamed response payload | 20 MB |
| Background request/response payload | **256 KB** |

## Writing a function (modern syntax)

```js
export default async (req, context) => new Response(JSON.stringify({ ok: true }), {
  headers: { 'content-type': 'application/json' } });
export const config = { path: '/api/listings/:id', method: ['GET'] };
```

- **Default URL:** `/.netlify/functions/<name>`.
- **`config.path`** uses URLPattern syntax. Named groups arrive in `context.params`.
- **`config.method`** restricts which HTTP methods the function answers.
- **Deployed functions are immutable per deploy.** Deploy Previews keep their own version.

## Background functions

- **Name them with the `-background` suffix,** or set `background = true` in `[functions.<name>]`.
- **The caller gets `202` at once.** The work continues for up to 15 min.
- **Netlify retries a failed run** after 1 minute, then after 2 minutes.
- **The response body is not returned.** Write the results to Supabase and let the browser poll.
- **Circlo use:** `agent-propose`, for long agent runs.

## Scheduled functions

- **Use a crontab expression in UTC,** inline (JS and TS) or in `netlify.toml` under `[functions.<name>] schedule = "@daily"`. Every RFC extension except `@reboot` and `@annually` is supported.
- **The body is JSON `{ "next_run": "<ISO-8601>" }`.** No payload and no POST data.
- **They run on their schedule only for published deploys,** not for Deploy Previews or branch deploys.
- **They cannot be invoked by URL.** Test one with **Run now** on the Functions page.
- **Circlo use:** `refresh-prices` (BLS) `@daily`, which must finish within 30 s.

## Streaming

- **Return a `ReadableStream` in the `Response`,** for example Server-Sent Events for agent chat.
- **The response can be up to 20 MB,** but execution is still limited to 60 s.
