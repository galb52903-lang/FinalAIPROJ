// The sign-in sheet (modal, not a route): login, errors, sign up validation, Google button, Escape, axe.
import { test, expect, users, expectNoSeriousA11y } from '../mocks/index.mjs';

const open = async (page) => { await page.goto('/'); await page.getByRole('button', { name: 'Sign in' }).click(); return page.getByRole('dialog'); };

test.describe('sign-in sheet', () => {
  test('opens as a dialog with labelled fields and Continue with Google', async ({ page, mock }) => {
    const dialog = await open(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Email')).toBeVisible();
    await expect(dialog.getByLabel('Password')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
    await expectNoSeriousA11y(page, 'sign-in sheet (login)');
  });

  test('wrong password shows a plain message and keeps the sheet open', async ({ page, mock }) => {
    mock.db.signInResult = null;
    const dialog = await open(page);
    await dialog.getByLabel('Email').fill('supplier@example.test');
    await dialog.getByLabel('Password').fill('wrong-password-1');
    await dialog.getByRole('button', { name: 'Log in', exact: true }).click();
    await expect(dialog.getByText(/email and password don.t match/i)).toBeVisible();
    await expect(dialog).toBeVisible();
    await expectNoSeriousA11y(page, 'sign-in sheet (error)');
  });

  test('correct credentials sign in, close the sheet and switch the header to Log out', async ({ page, mock }) => {
    mock.db.signInResult = users.supplier;
    const dialog = await open(page);
    await dialog.getByLabel('Email').fill('supplier@example.test');
    await dialog.getByLabel('Password').fill('correct-horse-1');
    await dialog.getByRole('button', { name: 'Log in', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
    expect(mock.db.calls.some((c) => c.path === '/auth/v1/token')).toBe(true);
  });

  test('sign up rejects a weak password before any network call', async ({ page, mock }) => {
    const dialog = await open(page);
    await dialog.getByRole('button', { name: 'Create account' }).click();
    await dialog.getByLabel('Your name').fill('Sam Supplier');
    await dialog.getByLabel('Email').fill('sam@example.test');
    await dialog.getByLabel('Password').fill('short1');
    await dialog.getByRole('button', { name: 'Create account', exact: true }).last().click();
    await expect(dialog.getByText(/at least 10 characters/i).first()).toBeVisible();
    expect(mock.db.calls.some((c) => c.path === '/auth/v1/signup')).toBe(false);
    await expectNoSeriousA11y(page, 'sign-in sheet (signup error)');
  });

  test('Escape closes the sheet and returns focus to the Sign in button', async ({ page, mock, isMobile }) => {
    test.skip(isMobile, 'keyboard check');
    const dialog = await open(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeFocused();
  });

  test('log out clears the session on this device', async ({ page, mock }) => {
    await mock.signInAs(users.supplier);
    await page.goto('/');
    await page.getByRole('button', { name: 'Log out' }).click();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  });
});
