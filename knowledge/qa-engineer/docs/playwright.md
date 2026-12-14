# Playwright: devices, network mocks, accessibility, offline

> Sources: https://playwright.dev/docs/emulation · https://playwright.dev/docs/mock (network) · https://playwright.dev/docs/accessibility-testing · Retrieved 2026-12-14

## Phone and desktop projects

```js
// playwright.config.js
import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  projects: [
    { name: 'iphone', use: { ...devices['iPhone 13'] } },   // WebKit
    { name: 'android', use: { ...devices['Pixel 7'] } },    // Chromium
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
});
```

- **`devices[...]` sets** the user agent, screen size, viewport, `deviceScaleFactor`, `isMobile` and `hasTouch`.
- **Override `viewport` after spreading the device,** because the device defines its own.
- **`page.setViewportSize()`** changes the size for one test.
- **This environment has only Chromium.** The iPhone project falls back to Chromium here (see `examples/mobile-a11y-and-mock.mjs`). Real WebKit runs in CI or on a Mac. Never run `playwright install` here.

## Mocking the network (Claude, GitHub, Supabase)

```js
await page.route('**/api/identify-material', (route) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixture) }));
await context.route('**/api/agent-*', (route) => route.fulfill({ status: 429, body: '{"error":"rate_limited"}' }));
```

- **`context.route` covers popups and new pages too.**
- **Mock every paid or external call in end-to-end tests.** No real keys are used in CI.
- **⚠️ Service workers hide requests from `route()`.** Circlo has a service worker, so for mock tests set `serviceWorkers: 'block'` in the context options. Test offline behaviour in a *separate* test with the worker allowed.

## Offline

- **`await context.setOffline(true)`.**
- **Load the page online first** so the service worker installs and caches the shell.

## Accessibility (axe)

```js
const { default: AxeBuilder } = await import('@axe-core/playwright');
const results = await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
expect(results.violations).toEqual([]);
```

- **Use `.include()` and `.exclude()` to scope a scan,** and `.disableRules([...])` only with a written reason.
- **Automated scans find only some problems.** Playwright recommends manual checks as well: keyboard only, VoiceOver and TalkBack, 200% zoom.
