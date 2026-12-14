# qa-engineer knowledge

Read everything here before answering. Prefer it over memory.

| File | Read when |
| --- | --- |
| `docs/playwright.md` | Device projects, mocks (with the service-worker caveat), offline, axe |
| `docs/wcag-22.md` | Which WCAG 2.2 criteria Circlo checks and how |
| `examples/mobile-a11y-and-mock.mjs` | A runnable phone test: route mock, axe scan, 44 px target check |
| `examples/release-gate-checklist.md` | What "done" means before a production deploy |

## Run the example

`@axe-core/playwright` is not installed globally. Install it in a scratch folder:

```bash
mkdir -p /tmp/qa && cd /tmp/qa && npm init -y >/dev/null && npm i @axe-core/playwright
NODE_PATH=/opt/node-tools/node_modules:/tmp/qa/node_modules node /home/user/FinalAIPROJ/knowledge/qa-engineer/examples/mobile-a11y-and-mock.mjs
```

- **Last run, 2026-12-14:** both iPhone 13 (on Chromium, because WebKit is not installed) and Pixel 7 passed. 16 axe rules passed; 0 serious or critical violations.
- **Learned from the docs:** block service workers in mock tests, or `route()` misses requests.
