// Real-Chromium check of the PWA shell (Nico): the shell loads, the manifest meets the install criteria,
// the service worker takes control, and offline behaviour works with the REAL sw.js.
// Run: NODE_PATH=/opt/node-tools/node_modules node tests/pwa/pwa-check.mjs   (uses Playwright's default Chromium)
// WebKit/iPhone behaviour (Share, then Add to Home Screen) must be checked by hand on a real iPhone.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startStaticServer } from './static-server.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const server = await startStaticServer();
const browser = await chromium.launch();
const results = [];
const step = async (name, fn) => { await fn(); results.push(name); console.log('ok  ' + name); };

try {
  const context = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await context.newPage();
  const base = server.base;

  await step('shell loads: header nav, footer links, tab bar, skip link', async () => {
    await page.goto(base + '/how-it-works');
    await page.locator('header.navbar').waitFor();
    for (const name of ['How it works', 'Resources']) {
      assert.equal(await page.locator('header nav a', { hasText: name }).count(), 1, `header ${name} exists (hidden under 480 px)`);
      assert.ok(await page.locator('footer').getByRole('link', { name }).isVisible(), `footer ${name}`);
    }
    const gh = page.locator('footer a[href="https://github.com/galb52903-lang/FinalAIPROJ"]');
    assert.equal(await gh.getAttribute('rel'), 'noopener noreferrer');
    assert.equal(await page.locator('nav.tabbar a').count(), 5);
    assert.equal(await page.locator('a.skip-link').getAttribute('href'), '#main');
    // Agents and Review are for super admins only: hidden for an anonymous visitor.
    assert.equal(await page.locator('header a[href="/agents"]').isVisible(), false);
    assert.equal(await page.locator('header a[href="/review"]').isVisible(), false);
    await page.waitForFunction(() => !document.getElementById('main').hasAttribute('aria-busy'));
    assert.equal(await page.locator('#main .spinner').count(), 0, 'router left the loading state');
    assert.equal(await page.locator('#offline-banner').isVisible(), false);
  });

  await step('router: link clicks use the history API (no reload) and mark the current page', async () => {
    await page.evaluate(() => { window.__marker = 'same-document'; });
    await page.locator('header nav').getByRole('link', { name: 'Resources' }).click();
    await page.waitForURL('**/resources');
    assert.equal(await page.evaluate(() => window.__marker), 'same-document');
    await page.waitForFunction(() => document.querySelector('header a[href="/resources"]').getAttribute('aria-current') === 'page');
    await page.goBack();
    await page.waitForURL('**/how-it-works');
    assert.equal(await page.evaluate(() => window.__marker), 'same-document');
    assert.match(await page.title(), /Circlo$/);
  });

  await step('manifest and icons meet the install criteria', async () => {
    const href = await page.locator('link[rel=manifest]').getAttribute('href');
    const m = await (await context.request.get(new URL(href, base).href)).json();
    assert.ok(m.name || m.short_name);
    assert.equal(m.start_url, '/');
    assert.equal(m.display, 'standalone');
    assert.ok(!m.prefer_related_applications);
    const size = async (src) => page.evaluate(async (u) => {
      const bmp = await createImageBitmap(await (await fetch(u)).blob()); return [bmp.width, bmp.height];
    }, src);
    for (const px of [192, 512]) {
      const icon = m.icons.find((i) => i.sizes === `${px}x${px}` && (i.purpose || 'any') === 'any');
      assert.ok(icon, `${px} icon`);
      assert.deepEqual(await size(icon.src), [px, px]);
    }
    const maskable = m.icons.find((i) => i.purpose === 'maskable');
    assert.ok(maskable);
    assert.deepEqual(await size(maskable.src), [512, 512]);
    const apple = await page.locator('link[rel=apple-touch-icon]').getAttribute('href');
    assert.deepEqual(await size(apple), [180, 180]);
    // Chromium's own installability verdict.
    // A separate context: an extra CDP session on the main page would break Playwright's offline emulation.
    const probeContext = await browser.newContext({ ...devices['Pixel 7'] });
    const probe = await probeContext.newPage();
    await probe.goto(base + '/');
    const cdp = await probeContext.newCDPSession(probe);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    assert.deepEqual(installabilityErrors, [], JSON.stringify(installabilityErrors));
    await probeContext.close();
  });

  await step('service worker installs, takes control and caches the shell under the build id', async () => {
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    const cached = await page.evaluate(async () => {
      const names = await caches.keys();
      const keys = (await (await caches.open('circlo-test-1')).keys()).map((r) => new URL(r.url).pathname);
      return { names, keys };
    });
    assert.deepEqual(cached.names, ['circlo-test-1']);
    for (const p of ['/index.html', '/offline.html', '/manifest.webmanifest', '/icons/icon-192.png', '/config.js', '/js/app.js', '/js/router.js']) {
      assert.ok(cached.keys.includes(p), 'precached ' + p);
    }
  });

  await step('online: API and cross-origin requests are never cached', async () => {
    await page.evaluate(() => fetch('/api/agents').catch(() => {}));
    const keys = await page.evaluate(async () => (await (await caches.open('circlo-test-1')).keys()).map((r) => new URL(r.url).pathname));
    assert.equal(keys.some((k) => k.startsWith('/api/') || k.startsWith('/auth/')), false);
  });

  await step('offline: the shell still opens, with the offline banner', async () => {
    await context.setOffline(true);
    await page.goto(base + '/sell');       // an uncached route: network fails, cached /index.html answers
    await page.locator('header.navbar').waitFor();
    await page.waitForFunction(() => !document.getElementById('main').hasAttribute('aria-busy'));
    assert.equal(await page.locator('#offline-banner').isVisible(), true);
    assert.match(await page.locator('#offline-banner').innerText(), /offline/i);
    // The page shows a clear message, not a blank screen or an endless spinner.
    assert.equal(await page.locator('#main .spinner').count(), 0);
    assert.ok((await page.locator('#main').innerText()).trim().length > 0);
  });

  await step('offline: /auth/* navigation shows offline.html, never the cached shell', async () => {
    await page.goto(base + '/auth/callback?code=abc');
    assert.equal(await page.locator('h1').textContent(), 'You need a connection for this');
    assert.equal(await page.locator('header.navbar').count(), 0);
  });

  await step('back online: the banner clears and the app works again', async () => {
    await context.setOffline(false);
    await page.goto(base + '/how-it-works');
    await page.locator('header.navbar').waitFor();
    assert.equal(await page.locator('#offline-banner').isVisible(), false);
  });

  await step('a new deploy: update banner, Reload swaps the worker, and the old cache is deleted', async () => {
    server.setBuild('test-2');
    await page.goto(base + '/how-it-works');
    await page.locator('#update-banner').waitFor({ state: 'visible' });
    await Promise.all([
      page.waitForEvent('framenavigated'),
      page.locator('#update-reload').click(),
    ]);
    await page.waitForFunction(async () => (await caches.keys()).join() === 'circlo-test-2');
    assert.deepEqual(await page.evaluate(() => caches.keys()), ['circlo-test-2']);
  });
  await step('iPhone: Add to Home Screen hint shows once and stays dismissed', async () => {
    const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
    const ios = await browser.newContext({ ...devices['Pixel 7'], userAgent: IPHONE_UA });
    const p = await ios.newPage();
    await p.goto(server.base + '/how-it-works');
    const hint = p.getByRole('region', { name: 'Install Circlo' });
    await hint.waitFor();
    assert.match(await hint.innerText(), /Share, then Add to Home Screen/);
    await hint.getByRole('button', { name: 'Got it' }).click();
    await p.reload();
    await p.locator('header.navbar').waitFor();
    assert.equal(await p.getByRole('region', { name: 'Install Circlo' }).count(), 0);
    await ios.close();
    // Android/desktop Chromium: no hint, install button stays hidden until beforeinstallprompt.
    assert.equal(await page.getByRole('region', { name: 'Install Circlo' }).count(), 0);
    assert.equal(await page.locator('#install-button').isVisible(), false);
  });
  await step('narrow phones (320 and 390 px): header text links hide, nothing overflows, targets stay tappable', async () => {
    for (const width of [320, 390, 479]) {
      const ctxN = await browser.newContext({ ...devices['Pixel 7'], viewport: { width, height: 700 } });
      const p = await ctxN.newPage();
      await p.goto(server.base + '/how-it-works');
      await p.locator('header.navbar').waitFor();
      assert.equal(await p.locator('header nav a[href="/how-it-works"]').isVisible(), false, `${width}: header link hidden`);
      assert.equal(await p.locator('footer').getByRole('link', { name: 'How it works' }).isVisible(), true);
      assert.equal(await p.locator('footer').getByRole('link', { name: 'Resources' }).isVisible(), true);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${width}: no horizontal scroll`);
      const h = await p.locator('header.navbar').evaluate((e) => e.getBoundingClientRect().height);
      assert.ok(h <= 80, `${width}: header is one row (${h}px)`);
      const box = await p.locator('#auth-button').boundingBox();
      assert.ok(box.height >= 44 && box.width >= 44, `${width}: sign in target`);
      await ctxN.close();
    }
    const wide = await browser.newContext({ ...devices['Pixel 7'], viewport: { width: 700, height: 700 } });
    const wp = await wide.newPage();
    await wp.goto(server.base + '/');
    assert.equal(await wp.locator('header nav a[href="/how-it-works"]').isVisible(), true, '700: header links show');
    await wide.close();
  });
} finally {
  await browser.close();
  await server.close();
}
console.log(`\n${results.length} checks passed`);
