# 3. PWA installability (iPhone and Android)

Circlo ships as a Progressive Web App: one codebase, installable from the browser, with no app store. That covers the MVP. A native wrapper such as Capacitor is only needed if app-store distribution or native-only features become requirements.

Retrieved 2026-12-14. Sources are listed at the end.

## What makes it installable

| Requirement | Detail | Source |
| --- | --- | --- |
| HTTPS | Served over HTTPS. Netlify provides this. | web.dev |
| Web app manifest | Linked from **every page** with `<link rel="manifest" href="/manifest.webmanifest">` | MDN |
| `name` or `short_name` | "Circlo" | web.dev |
| `icons` | Must include a **192 px and a 512 px** icon. Add a maskable variant too. | web.dev |
| `start_url` | `/` | web.dev |
| `display` | One of `fullscreen`, `standalone`, `minimal-ui`, `window-controls-overlay`. Use `standalone`. | web.dev |
| `prefer_related_applications` | Absent or `false` | web.dev |
| User engagement (Chrome) | The user must have clicked or tapped the page at least once | web.dev |
| Service worker | MDN says it is not required for installability, but it is required for an offline experience, so Circlo has one | MDN |

Suggested manifest:

```json
{
  "name": "Circlo – Surplus Materials Marketplace",
  "short_name": "Circlo",
  "id": "/",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "#0f766e",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "/icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
```

## iPhone and Android differences

| Topic | Android (Chrome) | iPhone (Safari) |
| --- | --- | --- |
| Install | The browser offers Install, and the app can show its own button using `beforeinstallprompt` | No install prompt. The user taps Share, then **Add to Home Screen**. Show a short how-to banner on iOS. |
| `beforeinstallprompt` | Supported in Chromium | Not available. MDN marks it **non-standard and experimental**, so treat it as a progressive enhancement only. |
| Camera photo | `<input type="file" accept="image/*" capture="environment">` opens the rear camera or the file picker | Same input works. The OS shows choices to take a photo or pick a file. |
| Icons | From the manifest | Also add `<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">` (180 × 180) |
| Push notifications | Web Push works | **Unverified in this session:** Apple documents Web Push for Home Screen web apps, but the page could not be read here. Not needed for the MVP, because messaging uses in-app polling. |

The `capture` attribute takes `user` (front camera) or `environment` (rear camera). For a material photo, use `environment`.

## Offline behaviour (service worker)

| Resource | Strategy |
| --- | --- |
| App shell (HTML, CSS, JS, icons, offline page) | Precache on install, cache-first |
| Browse pages and listing JSON already viewed | Network-first, falling back to the cache, with a "You are offline, showing saved results" banner |
| Listing photos (signed URLs) | Cache only while the URL is valid, because signed URLs expire |
| Create listing, AI identify, messages, Agents page | Network only. Offline they show "You need a connection for this". |
| Draft listing form | Save the draft in IndexedDB so the user does not lose typing when offline |

Bump the cache version on every deploy, and delete old caches in the `activate` event, so an Approve-triggered redeploy reaches users.

## When to use Capacitor instead

Capacitor is a cross-platform native runtime that wraps a web app as iOS and Android apps, with plugins for native device features. Consider it only if:

- Circlo must be listed in the App Store or Google Play (for sales or trust reasons),
- it needs native-only features such as background location or advanced camera control,
- iOS limits on Home Screen web apps turn out to block a key feature.

None of these apply to the MVP. The PWA can be wrapped with Capacitor later without rewriting the UI.

## Sources

- MDN, Making PWAs installable: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
- web.dev, What does it take to be installable?: https://web.dev/articles/install-criteria
- MDN, BeforeInstallPromptEvent: https://developer.mozilla.org/en-US/docs/Web/API/BeforeInstallPromptEvent
- MDN, HTML `capture` attribute: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/capture
- Apple, Sending web push notifications (not readable in this session): https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
- Capacitor docs: https://capacitorjs.com/docs
