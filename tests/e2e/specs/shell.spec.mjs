// Shell and navigation: header, tab bar, footer, gated routes, skip link, not-found. Plan section 3 (routes).
import { test, expect, pageExists, expectNoSeriousA11y } from '../mocks/index.mjs';

test.describe('app shell', () => {
  test('header, tab bar and footer links are present', async ({ page, mock }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Circlo, home' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    const tabs = page.getByRole('navigation', { name: 'Sections' });
    for (const label of ['Browse', 'List', 'Needs', 'Messages', 'Account']) await expect(tabs.getByRole('link', { name: label })).toHaveCount(1);
    const footer = page.getByRole('navigation', { name: 'Footer' });
    for (const label of ['How it works', 'Resources', 'Policy']) await expect(footer.getByRole('link', { name: label })).toBeVisible();
    await expect(footer.getByRole('link', { name: /GitHub/ })).toHaveAttribute('href', 'https://github.com/galb52903-lang/FinalAIPROJ');
    await expect(footer.getByRole('link', { name: /GitHub/ })).toHaveAttribute('rel', /noopener/);
  });

  test('admin links stay hidden for anonymous visitors and regular users', async ({ page, mock }) => {
    await page.goto('/');
    await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Agents' })).toBeHidden();
    await mock.signInAs((await import('../mocks/fixtures.mjs')).users.supplier);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Agents' })).toBeHidden();
  });

  test('admin links show for the super admin', async ({ page, mock }) => {
    await mock.signInAs((await import('../mocks/fixtures.mjs')).users.admin);
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Primary' });
    await expect(nav.getByRole('link', { name: 'Agents' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Review' })).toBeVisible();
  });

  test('skip link moves focus to main content', async ({ page, mock, isMobile }) => {
    test.skip(isMobile, 'keyboard-only check');
    await page.goto('/');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main')).toBeFocused();
  });

  test('in-app links navigate without a full reload and update the title', async ({ page, mock }) => {
    test.fixme(!pageExists('how-it-works'), 'TODO: pages/how-it-works.js (Wren) not written yet');
    await page.goto('/');
    await page.evaluate(() => { window.__marker = 'same-document'; });
    await page.getByRole('navigation', { name: 'Footer' }).getByRole('link', { name: 'How it works' }).click();
    await expect(page).toHaveURL(/\/how-it-works$/);
    await expect(page).toHaveTitle(/How it works/);
    expect(await page.evaluate(() => window.__marker)).toBe('same-document');
  });

  test('gated route opens the sign-in sheet for anonymous visitors', async ({ page, mock }) => {
    await page.goto('/my-listings');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  });

  test('a regular user is told the admin pages are for admins', async ({ page, mock }) => {
    await mock.signInAs((await import('../mocks/fixtures.mjs')).users.supplier);
    await page.goto('/agents');
    await expect(page.getByRole('heading', { name: /for Circlo admins/ })).toBeVisible();
    expect(mock.apiCalls('agents')).toHaveLength(0);
  });

  test('unknown path shows the not-found page', async ({ page, mock }) => {
    test.fixme(!pageExists('not-found'), 'TODO: pages/not-found.js (Wren) not written yet');
    await page.goto('/no/such/page');
    await expect(page.getByRole('heading', { name: /not found|couldn.t find/i })).toBeVisible();
  });

  test('static pages: how it works and resources (links, GitHub repo)', async ({ page, mock }) => {
    test.fixme(!(pageExists('how-it-works') && pageExists('resources')), 'TODO: how-it-works.js and resources.js (Wren) not written yet');
    await page.goto('/how-it-works');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoSeriousA11y(page, '/how-it-works');
    await page.goto('/resources');
    await expect(page.getByRole('link', { name: /FinalAIPROJ|GitHub/ }).first()).toHaveAttribute('href', /github\.com\/galb52903-lang\/FinalAIPROJ/);
    await expectNoSeriousA11y(page, '/resources');
  });

  test('axe: shell on the browse page', async ({ page, mock }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoSeriousA11y(page, '/');
  });

  test('axe: policy page', async ({ page, mock }) => {
    await page.goto('/policy');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoSeriousA11y(page, '/policy');
  });
});
