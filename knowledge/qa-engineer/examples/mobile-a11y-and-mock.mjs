// Worked example: phone-viewport test with a mocked Claude-backed API and an axe accessibility scan.
// Needs: playwright and @axe-core/playwright (npm i -D @playwright/test @axe-core/playwright).
// Run:   node knowledge/qa-engineer/examples/mobile-a11y-and-mock.mjs
// Facts (playwright.dev, 2026-12-14): devices[...] presets set user agent, viewport and touch;
// page.route(...).fulfill() mocks a request; new AxeBuilder({ page }).withTags([...]).analyze() runs axe.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';

// Resolve from the current folder first (project node_modules), then globally installed packages.
const require = createRequire(join(process.cwd(), 'noop.js'));
const { chromium, webkit, devices } = require('playwright');
const AxeBuilder = require('@axe-core/playwright').default;

// A tiny stand-in for the Create listing screen.
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Create listing</title>
<style>body{font:17px system-ui;margin:16px;color:#111;background:#fff} button{min-height:44px;min-width:44px;background:#0f766e;color:#fff;border:0;border-radius:10px;padding:0 16px}
input{min-height:44px;font-size:17px} .warn{color:#7c2d12;background:#ffedd5;padding:8px;border-radius:8px}</style></head>
<body><main><h1>Create listing</h1>
<form id="f"><label for="photo">Photo of the material</label>
<input id="photo" type="file" accept="image/*" capture="environment">
<button type="submit">Identify with AI</button></form>
<section aria-live="polite" id="out"></section></main>
<script>
document.getElementById('f').onsubmit = async (e) => {
  e.preventDefault();
  const r = await fetch('/api/identify-material', { method: 'POST' });
  const d = await r.json();
  const out = document.getElementById('out');
  const h = Object.assign(document.createElement('h2'), { textContent: d.title });
  out.replaceChildren(h);
  if (d.status === 'pending_review') out.append(Object.assign(document.createElement('p'), { className: 'warn', textContent: 'This listing needs a quick safety review before it goes live.' }));
};
</script></body></html>`;

const MOCK = { title: '4 steel drums (estimated)', status: 'pending_review', hazard_flag: true };

// iPhone presets should run in WebKit. If WebKit is not installed (as in a container that only
// ships Chromium), fall back to Chromium with the same viewport and touch, and say so.
async function launch(browserType) {
  try { return { browser: await browserType.launch(), engine: browserType.name() }; } catch (e) {
    if (browserType === chromium) throw e;
    return { browser: await chromium.launch(), engine: 'chromium (WebKit not installed)' };
  }
}

for (const [name, browserType] of [['iPhone 13', webkit], ['Pixel 7', chromium]]) {
  const { browser, engine } = await launch(browserType);
  try {
    const context = await browser.newContext({ ...devices[name], serviceWorkers: 'block' }); // SWs hide requests from route()
    const page = await context.newPage();
    await page.route('https://circlo.test/', (route) => route.fulfill({ contentType: 'text/html', body: PAGE }));
    // Claude is never called in tests: the function's response is mocked.
    await page.route('**/api/identify-material', (route) => route.fulfill({ json: MOCK }));
    await page.goto('https://circlo.test/');
    await page.getByRole('button', { name: 'Identify with AI' }).click();
    await page.getByText('needs a quick safety review').waitFor();

    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    const serious = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
    assert.deepEqual(serious.map((v) => v.id), [], `axe violations on ${name}`);
    const box = await page.getByRole('button', { name: 'Identify with AI' }).boundingBox();
    assert.ok(box.height >= 44, 'touch target at least 44 px tall');
    console.log(`${name} [${engine}]: hazard flow shows the review notice; axe: ${results.passes.length} rules passed, 0 serious/critical violations`);
  } finally {
    await browser.close();
  }
}
