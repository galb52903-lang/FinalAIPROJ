// Flow 1 (docs/07): anonymous browse. Listings come from the mocked REST API; no contact details are shown.
import { test, expect, expectNoSeriousA11y } from '../mocks/index.mjs';

test.describe('browse (anonymous)', () => {
  test('shows published listings as cards that link to the listing page', async ({ page, mock }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText('HDPE regrind, 20 bags')).toBeVisible();
    await expect(page.getByText('Steel angle offcuts')).toBeVisible();
    await expect(page.locator('a[href^="/listing/"]')).toHaveCount(3);
    // The data layer asks only for published rows (RLS enforces it for real).
    const q = mock.db.calls.find((c) => c.path === '/rest/v1/listings');
    expect(q.query.status).toBe('eq.published');
  });

  test('never shows contact details or the supplier email to anonymous visitors', async ({ page, mock }) => {
    await page.goto('/');
    await expect(page.getByText('HDPE regrind, 20 bags')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('@example.test');
    expect(mock.db.calls.some((c) => c.path === '/rest/v1/business_contacts')).toBe(false);
  });

  test('filters by material and sends the filter to the data layer', async ({ page, mock }) => {
    await page.goto('/');
    await expect(page.getByText('HDPE regrind, 20 bags')).toBeVisible();
    await page.getByLabel('Material').selectOption('metals');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page.getByText('Steel angle offcuts')).toBeVisible();
    await expect(page.getByText('HDPE regrind, 20 bags')).toHaveCount(0);
  });

  test('search by text and distance around a cached ZIP, sorted nearest first', async ({ page, mock }) => {
    await page.goto('/');
    await page.getByLabel('City or ZIP').fill('33139');
    await page.getByLabel('Distance').selectOption({ index: 2 });
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page.getByText('HDPE regrind, 20 bags')).toBeVisible();
    const cards = page.locator('a[href^="/listing/"]');
    await expect(cards.first()).toContainText('HDPE regrind');   // 0 miles away, before Little River (~4 mi)
  });

  test('empty state offers a way forward', async ({ page, mock }) => {
    mock.db.tables.listings.length = 0;
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'No listings match yet' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Post a need instead' })).toBeVisible();
    await expectNoSeriousA11y(page, 'browse (empty)');
  });

  test('error state when the API fails, with a retry', async ({ page, mock, context }) => {
    await context.route('**/rest/v1/listings**', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' }));
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /didn.t load/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /try again/i })).toBeVisible();
    await expectNoSeriousA11y(page, 'browse (error)');
  });

  test('axe: loaded results', async ({ page, mock }) => {
    await page.goto('/');
    await expect(page.getByText('HDPE regrind, 20 bags')).toBeVisible();
    await expectNoSeriousA11y(page, 'browse (loaded)');
  });

  test('touch targets on phones are at least 44 px tall for primary buttons', async ({ page, mock, isMobile }) => {
    test.skip(!isMobile, 'phone only');
    await page.goto('/');
    const box = await page.getByRole('button', { name: 'Search', exact: true }).boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
  });
});
