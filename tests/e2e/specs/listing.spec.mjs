// Listing detail: photo, price insight, CO2e estimate with EPA WARM link, contact gating, report link.
import { test, expect, users, pageExists, expectNoSeriousA11y } from '../mocks/index.mjs';
import { ids } from '../mocks/fixtures.mjs';

test.describe('listing detail', () => {
  test.fixme(!pageExists('listing'), 'TODO: pages/listing.js (Wren) not written yet; enable when it lands');

  test('shows the listing, an insight line and a labelled CO2e estimate', async ({ page, mock }) => {
    await page.goto(`/listing/${ids.l3}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Dimensional lumber, 2x4' })).toBeVisible();
    await expect(page.getByText(/CO2e/)).toBeVisible();
    await expect(page.getByRole('link', { name: /EPA WARM/ })).toHaveAttribute('href', /epa\.gov/);
    await expect(page.getByText(/estimate/i).first()).toBeVisible();
  });

  test('contact details are hidden when signed out and asked for on sign-in', async ({ page, mock }) => {
    await page.goto(`/listing/${ids.l1}`);
    await expect(page.locator('body')).not.toContainText('@example.test');
    await page.getByRole('button', { name: /contact|message/i }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('a missing listing shows a friendly message', async ({ page, mock }) => {
    await page.goto('/listing/00000000-0000-4000-8000-000000000000');
    await expect(page.getByRole('heading', { name: /not available|not found|couldn.t find/i })).toBeVisible();
    await expectNoSeriousA11y(page, 'listing (missing)');
  });

  test('photo has alt text and the page passes axe', async ({ page, mock }) => {
    await page.goto(`/listing/${ids.l1}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    for (const img of await page.locator('main img').all()) await expect(img).toHaveAttribute('alt', /.+/);
    await expectNoSeriousA11y(page, 'listing (loaded)');
  });
});
