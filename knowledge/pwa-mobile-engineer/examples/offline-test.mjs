// Worked example: prove the PWA is installable and works offline, in real Chromium.
// Run: node knowledge/pwa-mobile-engineer/examples/offline-test.mjs
// 1) checks the manifest against web.dev's install criteria
// 2) serves offline-demo/ on localhost, lets the service worker install, cuts the network,
//    and checks that browse still shows saved results and new pages show offline.html.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
// createRequire finds a globally installed Playwright too (ESM imports ignore NODE_PATH).
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const ROOT = join(dirname(fileURLToPath(import.meta.url)), 'offline-demo');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

// --- 1. manifest checks (web.dev install criteria) ---
const m = JSON.parse(await readFile(join(ROOT, 'manifest.webmanifest'), 'utf8'));
assert.ok(m.name || m.short_name, 'name or short_name');
for (const size of ['192x192', '512x512']) assert.ok(m.icons.some((i) => i.sizes === size), `icon ${size}`);
assert.ok(m.start_url, 'start_url');
assert.ok(['fullscreen', 'standalone', 'minimal-ui', 'window-controls-overlay'].includes(m.display), 'display');
assert.ok(!m.prefer_related_applications, 'prefer_related_applications must be absent or false');
console.log('manifest: meets install criteria');

// --- 2. offline behaviour ---
const server = http.createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  if (path === '/api/listings.json') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify([{ title: 'HDPE offcuts, 1,200 lbs' }, { title: 'Pallets, 40 pieces' }]));
  }
  try {
    const file = path === '/' ? 'index.html' : path.slice(1);
    const body = await readFile(join(ROOT, file));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://localhost:${server.address().port}`;

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await context.newPage();
  await page.goto(base);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.reload(); // controlled load caches /api/listings.json
  await page.locator('#results li').first().waitFor();

  await context.setOffline(true);
  await page.reload();
  await page.locator('#results li').first().waitFor();
  const items = await page.locator('#results li').allTextContents();
  assert.deepEqual(items, ['HDPE offcuts, 1,200 lbs', 'Pallets, 40 pieces']);
  assert.equal(await page.locator('#banner').isVisible(), true);
  console.log('offline: browse shows saved results and the offline banner');

  await page.goto(`${base}/create-listing`);
  assert.equal(await page.locator('h1').textContent(), 'You need a connection for this');
  console.log('offline: an uncached page shows offline.html');
} finally {
  await browser.close();
  server.close();
}
