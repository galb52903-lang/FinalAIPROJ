# Making Circlo installable (iPhone and Android)

> Sources: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable · https://developer.mozilla.org/en-US/docs/Web/Manifest · https://web.dev/articles/install-criteria · https://developer.mozilla.org/en-US/docs/Web/API/BeforeInstallPromptEvent · Retrieved 2026-12-14

## Installability criteria

| Requirement | Circlo value |
| --- | --- |
| Served over **HTTPS**, or `localhost`/`127.0.0.1` | Netlify HTTPS |
| A manifest linked with `<link rel="manifest" href="/manifest.webmanifest">` | ✓ |
| `name` or `short_name` | "Circlo" |
| `icons` with **192 px and 512 px** | Plus a maskable 512 in the manifest, and a 180 px `<link rel="apple-touch-icon">` for iPhone |
| `start_url` | `/` |
| `display`: `fullscreen`, `standalone`, `minimal-ui` or `window-controls-overlay` (Chrome) | `standalone` |
| `prefer_related_applications` absent or false | absent |
| Recommended: `id` | `"/"` |
| Chrome also applies user engagement heuristics | — |

- **A service worker is not required for installation** (MDN), but Circlo uses one for offline browsing.
- **On Android, `description` and `screenshots`** are shown in the richer install prompt.

## Platforms

- **Android (Chrome):**
  - `beforeinstallprompt` fires once the criteria are met.
  - Call `preventDefault()`, keep the event, then show Circlo's own **Install app** button.
  - On tap, call `event.prompt()` and read `userChoice`.
  - **The event is non-standard and experimental** (Chromium only). Never depend on it for anything except the button.
- **iPhone:**
  - **iOS 16.4 and later** install from the **Share** menu, in Safari, Chrome, Edge, Firefox or Orion. iOS 16.3 and earlier: Safari only.
  - There is no `beforeinstallprompt`, so show a one-time hint: "Tap Share, then Add to Home Screen" (see `examples/offline-demo/index.html`).
- **Desktop:** Chrome, Edge and Safari (Add to Dock, macOS Sonoma and later) can install too.
- **App stores later:** PWABuilder or Capacitor (https://capacitorjs.com/docs) can wrap the same web app. Capacitor is "a cross-platform native runtime … web native apps". This is out of scope for the MVP (decision 0001).

## Camera capture

```html
<input type="file" accept="image/*" capture="environment">
```

- **`capture` takes `environment` (rear camera) or `user` (front camera).** It was formerly a boolean.
- **Where `capture` is unsupported, the browser shows a normal file picker.** This also lets the user pick an existing photo, which Circlo wants anyway.
- **Resize in the browser before upload:** draw to a canvas at 1568 px on the long edge, then `canvas.toBlob(cb, 'image/jpeg', 0.85)`. This also strips EXIF data, including GPS.
