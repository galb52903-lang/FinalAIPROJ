// Cross-page flow (Wren + Kit): a signed-in buyer with no business taps "message" on a listing
// (/listing/<id>?message=1), is sent to /business?next=..., creates a business, and lands in /messages/<conversation id>.
import { test, expect, users } from '../mocks/index.mjs';
import { ids } from '../mocks/fixtures.mjs';

test('buyer without a business: listing ?message=1 -> /business -> create -> conversation', async ({ page, mock }) => {
  await mock.signInAs(users.noBusiness);
  await page.goto(`/listing/${ids.l1}?message=1`);
  // Sent to the business form with a safe next path.
  await expect(page).toHaveURL(/\/business\?next=/);
  expect(decodeURIComponent(new URL(page.url()).searchParams.get('next'))).toBe(`/listing/${ids.l1}?message=1`);
  await expect(page.getByRole('heading', { name: 'Tell us about your business' })).toBeVisible();

  await page.getByLabel('Business name').fill('Nia New Metals');
  await page.getByLabel('City').fill('Miami');
  await page.getByLabel('ZIP code').fill('33139');
  await page.getByLabel('Contact email').fill('new@example.test');
  await page.getByRole('button', { name: 'Save business' }).click();

  // create_business ran, the profile was refreshed, and the listing page continued into the conversation.
  await expect(page).toHaveURL(new RegExp(`/messages/${ids.conv}$`));
  expect(mock.db.calls.some((c) => c.path === '/rest/v1/rpc/create_business')).toBe(true);
  expect(mock.db.calls.some((c) => c.path === '/rest/v1/rpc/start_conversation' && c.body?.p_listing_id === ids.l1)).toBe(true);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // Back must not bounce through ?message=1 again (the redirect replaced the entry).
  await page.goBack();
  await expect(page).not.toHaveURL(/message=1/);
});

test('invalid business form shows field errors and does not call the database', async ({ page, mock }) => {
  await mock.signInAs(users.noBusiness);
  await page.goto(`/business?next=${encodeURIComponent('/')}`);
  await page.getByRole('button', { name: 'Save business' }).click();
  await expect(page.getByText('Enter a 5-digit ZIP code.')).toBeVisible();
  expect(mock.db.calls.some((c) => c.path === '/rest/v1/rpc/create_business')).toBe(false);
});
