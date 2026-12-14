# Service worker: lifecycle and Circlo's caching rules

> Source: https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers · Retrieved 2026-12-14

## Lifecycle

- **HTTPS only** (localhost is allowed for development). A service worker acts like a proxy between the page and the network.
- **Lifecycle:** `register`, then `install` (populate a **versioned** cache), then `activate` (delete old caches), then `fetch` events.
- **An updated worker waits** until no page uses the old one. `self.skipWaiting()` and `clients.claim()` speed this up. Use them only when an immediate switch cannot break an open page.
- **Scope:** the worker controls pages under its own path, so serve `sw.js` from the root (`/sw.js`).

## Circlo's caching rules (implemented in `examples/offline-demo/sw.js`)

| Request | Strategy | Why |
| --- | --- | --- |
| App shell (HTML, CSS, JS, icons) | Cache first, versioned `circlo-vN` | Fast, works offline |
| `GET /api/listings*` | Network first, falling back to cache | Fresh results when online; the last results when offline, with a banner |
| `identify-material`, `messages`, `agent-*`, auth | **Network only, never cached** | Private or per-user data, or AI calls |
| Navigation to an uncached page while offline | `offline.html` | A clear message instead of a browser error |

**Never cache:**

- responses that contain another user's data;
- signed photo URLs past their expiry;
- anything from the Agent Console.
