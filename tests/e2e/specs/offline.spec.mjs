// Flow 6 (docs/07): with the service worker active and the network cut, Browse still opens from cache with the
// offline banner. This spec ALLOWS the service worker (the others block it so route() mocks see every request).
import { test, expect } from '../mocks/index.mjs';

test.use({ serviceWorkers: 'allow' });

test('offline: the shell opens from cache and shows the offline banner', async ({ page, context, mock, browserName }) => {
  await page.goto('/');
  await expect(page.getByText('HDPE regrind, 20 bags')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();                                   // now controlled by the worker
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#offline-banner')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Circlo, home' })).toBeVisible();
});

test('offline: create listing says a connection is needed', async ({ page, context, mock }) => {
  test.fixme(true, 'TODO: enable with pages/sell.js (Wren). Expect "You need a connection" when offline (docs/07 flow 6).');
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await context.setOffline(true);
  await page.goto('/sell');
  await expect(page.getByText(/need a connection/i)).toBeVisible();
});
