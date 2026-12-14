---
name: pwa-manifest-and-service-worker
description: "Make Circlo an installable, offline-capable PWA on iPhone and Android, including camera capture. Use for the manifest, service worker, icons, offline states and install UI."
---

# Pwa manifest and service worker

## Installable (MDN and web.dev, read 2026-12-14)

- HTTPS.
- A manifest linked from **every page**, with:
  - `name` or `short_name`,
  - icons of **192 and 512 px** (plus a maskable one),
  - `start_url`,
  - `display: standalone`,
  - no `prefer_related_applications`.
- Chrome also needs one click or tap on the page.
- iOS has **no install prompt**. Show an "Add to Home Screen" how-to (Share, then Add to Home Screen) and add `apple-touch-icon` (180 × 180).
- `beforeinstallprompt` is non-standard. Use it only as an enhancement on Chromium.

## Camera

Use `<input type="file" accept="image/*" capture="environment">`, which opens the rear camera or the picker on both platforms. Resize to ≤ 1568 px JPEG in the browser before upload.

## Service worker

| Resource | Strategy |
| --- | --- |
| App shell and offline page | Precache, cache-first |
| Browse and listing JSON | Network-first with cache fallback, plus an offline banner |
| Signed photo URLs | Cache only until they expire |
| Create, AI, messages, Agents | Network-only with a "You need a connection" message |
| Draft listing | IndexedDB |

Version the cache on every deploy and delete old caches in `activate`.

## Capacitor

Only for an App Store or Play listing, or native-only features. Not in the MVP.
