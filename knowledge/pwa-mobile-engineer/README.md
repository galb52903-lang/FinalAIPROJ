# pwa-mobile-engineer knowledge

Read everything here before answering. Prefer it over memory.

| File | Read when |
| --- | --- |
| `docs/installable-pwa.md` | Manifest, icons, the install button, the iPhone hint, camera input |
| `docs/service-worker.md` | Caching strategy, updates, offline pages |
| `examples/offline-demo/` | A complete small PWA: manifest, icons, `sw.js`, `offline.html`, and `index.html` (renders with `textContent`) |
| `examples/offline-test.mjs` | Playwright on a Pixel 7 profile: install criteria, offline browse, offline fallback |

## Run

```bash
NODE_PATH=/opt/node-tools/node_modules node knowledge/pwa-mobile-engineer/examples/offline-test.mjs
```

**Last run, 2026-12-14:** all 3 checks passed in Chromium.

- **WebKit is not installed here,** so iPhone behaviour (Share then Add to Home Screen) must be checked by hand on a real iPhone. That is a QA handoff.
- **Lesson:** the first demo rendered titles with `innerHTML`. It was changed to `textContent` (XSS).
