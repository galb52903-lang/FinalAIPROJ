// Flows 2 and 3 (docs/07): sign in, take a photo, AI prefill (mocked), confirm and publish; hazard -> pending_review.
// Claude is never called: /api/identify-material is mocked with the contract shapes (plan section 5, Iris's cases).
import { test, expect, users, pageExists, expectNoSeriousA11y } from '../mocks/index.mjs';
import { TINY_PNG } from '../mocks/supabase.mjs';

const photo = { name: 'material.png', mimeType: 'image/png', buffer: TINY_PNG };

test.describe('create listing with mocked identify', () => {
  test.fixme(!pageExists('sell'), 'TODO: pages/sell.js (Wren + Iris) not written yet; enable when it lands');

  test.beforeEach(async ({ mock }) => { await mock.signInAs(users.supplier); });

  test('a signed-out visitor is asked to sign in first', async ({ page, mock }) => {
    mock.db.currentUser = null;
    await page.addInitScript(() => localStorage.clear());
    await page.goto('/sell');
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('photo -> AI prefill -> edit -> publish', async ({ page, mock }) => {
    await page.goto('/sell');
    await page.locator('input[type="file"]').first().setInputFiles(photo);
    await expect(page.getByLabel(/title/i)).toHaveValue('HDPE regrind (estimated)');
    expect(mock.apiCalls('identify-material')).toHaveLength(1);
    const call = mock.apiCalls('identify-material')[0];
    expect(call.auth).toMatch(/^Bearer /);
    expect(call.body.photo_paths[0]).toMatch(/^1111[\w-]+\/[\w-]+\/[\w-]+/);   // <business_id>/<listing_id>/<file>
    await page.getByLabel(/title/i).fill('HDPE regrind, 20 bags (edited)');
    await page.getByLabel(/not hazardous|no hazardous/i).check();
    await page.getByRole('button', { name: /publish/i }).click();
    await expect(page.getByText(/published|is live/i).first()).toBeVisible();
    await expectNoSeriousA11y(page, 'sell (published)');
  });

  test('low confidence marks the uncertain fields for the supplier to check', async ({ page, mock }) => {
    mock.api.identify = 'lowConfidence';
    await page.goto('/sell');
    await page.locator('input[type="file"]').first().setInputFiles(photo);
    await expect(page.getByText(/check|not sure|double-check/i).first()).toBeVisible();
    await expectNoSeriousA11y(page, 'sell (low confidence)');
  });

  test('hazard flag sends the listing to review and never shows the model reason', async ({ page, mock }) => {
    mock.api.identify = 'hazard';
    mock.db.forcePublishStatus = 'pending_review';
    await page.goto('/sell');
    await page.locator('input[type="file"]').first().setInputFiles(photo);
    await expect(page.getByText(/safety review|review/i).first()).toBeVisible();
    await expect(page.locator('body')).not.toContainText('hazard_reason');
  });

  for (const key of ['rateLimited', 'unavailable', 'forbidden', 'notFound']) {
    test(`identify ${key}: the form stays usable by hand`, async ({ page, mock }) => {
      mock.api.identify = key;
      await page.goto('/sell');
      await page.locator('input[type="file"]').first().setInputFiles(photo);
      await expect(page.getByRole('alert').or(page.getByRole('status')).filter({ hasText: /./ }).first()).toBeVisible();
      await expect(page.getByLabel(/title/i)).toBeEditable();
      await expectNoSeriousA11y(page, `sell (${key})`);
    });
  }
});
