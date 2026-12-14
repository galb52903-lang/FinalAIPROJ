// Flow 7 (docs/07): Agent Console. Non-admin blocked; agent list; chat (SSE mocked); propose -> diff; Approve once;
// error cases; Refresh prices. GitHub is never reached: /api/agent-approve is mocked, and the fixture fails the test if
// the page calls api.github.com. The real ref/blobs/tree/commit/ref-update order (no force) is asserted in
// tests/functions/agent-approve.test.mjs against a fake GitHub (function level, Quinn).
// Locators below follow the plan; adjust to Quinn's final labels when pages/agents.js lands (TODO).
import { test, expect, users, pageExists, expectNoSeriousA11y } from '../mocks/index.mjs';

test.describe('agent console', () => {
  test('non-admin is blocked and no agent endpoint is called', async ({ page, mock }) => {
    await mock.signInAs(users.supplier);
    await page.goto('/agents');
    await expect(page.getByRole('heading', { name: /for Circlo admins/ })).toBeVisible();
    expect(mock.api.calls.filter((c) => c.path.startsWith('/api/agent'))).toEqual([]);
  });

  test('anonymous visitor gets the sign-in sheet', async ({ page, mock }) => {
    await page.goto('/agents');
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test.describe('as super admin', () => {
    test.fixme(!pageExists('agents'), 'TODO: pages/agents.js (Quinn) not written yet; enable when it lands');
    test.beforeEach(async ({ mock }) => { await mock.signInAs(users.admin); });

    test('lists every agent with model, personality and knowledge, and passes axe', async ({ page, mock }) => {
      await page.goto('/agents');
      await expect(page.getByText('Tess').first()).toBeVisible();
      await expect(page.getByText('Vera').first()).toBeVisible();
      await expect(page.getByText(/sonnet/i).first()).toBeVisible();
      await expect(page.getByText(/Thorough and friendly/)).toBeVisible();
      await expect(page.getByText(/3 of 12|3\s*\/\s*12/)).toBeVisible();   // approvals used this month
      expect(mock.apiCalls('agents')[0].auth).toMatch(/^Bearer /);
      await expectNoSeriousA11y(page, 'agents (loaded)');
    });

    test('chat streams a reply into a polite live region', async ({ page, mock }) => {
      await page.goto('/agents');
      await page.getByRole('button', { name: /Tess/ }).first().click();
      await page.getByLabel(/message/i).fill('Hello team');
      await page.getByRole('button', { name: /^send/i }).click();
      await expect(page.getByText('Hello from the mocked agent.')).toBeVisible();
      const body = mock.apiCalls('agent-chat')[0].body;
      expect(body.agent).toBe('qa-engineer');
      expect(body.messages.at(-1)).toEqual({ role: 'user', content: 'Hello team' });
      await expect(page.locator('[aria-live="polite"]').first()).toContainText('mocked agent');
    });

    test('chat: spend limit (429) shows a plain message', async ({ page, mock }) => {
      mock.api.chat = { ...mock.api.chat, status: 429, error: { error: 'rate_limited', message: 'Daily chat limit reached.' } };
      await page.goto('/agents');
      await page.getByRole('button', { name: /Tess/ }).first().click();
      await page.getByLabel(/message/i).fill('Hello');
      await page.getByRole('button', { name: /^send/i }).click();
      await expect(page.getByText(/limit/i).first()).toBeVisible();
    });

    test('propose -> diff -> Approve commits once; a second click does nothing', async ({ page, mock }) => {
      await page.goto('/agents');
      await page.getByRole('button', { name: /Tess/ }).first().click();
      await page.getByLabel(/request|change|propose/i).first().fill('Add a comment to format.js');
      await page.getByRole('button', { name: /propose/i }).click();
      await expect(page.getByText('e2e proposal marker')).toBeVisible({ timeout: 15_000 });    // the diff
      expect(mock.apiCalls('agent-propose')).toHaveLength(1);
      expect(mock.apiCalls('agent-propose')[0].body).toEqual({ proposal_id: expect.any(String) });
      expect(mock.db.calls.some((c) => c.path === '/rest/v1/rpc/create_agent_proposal')).toBe(true);
      const approve = page.getByRole('button', { name: /^approve/i });
      await approve.click();
      await approve.click({ force: true, trial: false }).catch(() => {});   // already disabled or gone: must not send again
      await expect(page.getByText(/committed|a{7}/i).first()).toBeVisible();
      expect(mock.apiCalls('agent-approve')).toHaveLength(1);
      expect(mock.api.forbidden).toEqual([]);                            // never talked to GitHub from the browser
      await expectNoSeriousA11y(page, 'agents (committed)');
    });

    test('approve conflict (main moved) shows "Not committed" with Reject', async ({ page, mock }) => {
      mock.db.tables.agent_proposals.push((await import('../mocks/fixtures.mjs')).proposal());
      mock.api.approve = { status: 409, body: { error: 'conflict', message: 'main_moved' } };
      await page.goto('/agents');
      await page.getByRole('button', { name: /^approve/i }).click();
      await expect(page.getByText(/not committed/i)).toBeVisible();
      await expect(page.getByRole('button', { name: /reject/i })).toBeVisible();
    });

    test('monthly approval limit (429) is explained', async ({ page, mock }) => {
      mock.db.tables.agent_proposals.push((await import('../mocks/fixtures.mjs')).proposal());
      mock.api.approve = { status: 429, body: { error: 'rate_limited', message: 'Monthly limit reached.' } };
      await page.goto('/agents');
      await page.getByRole('button', { name: /^approve/i }).click();
      await expect(page.getByText(/limit/i).first()).toBeVisible();
    });

    test('reject goes straight to the database (rpc), not a function', async ({ page, mock }) => {
      mock.db.tables.agent_proposals.push((await import('../mocks/fixtures.mjs')).proposal());
      await page.goto('/agents');
      await page.getByRole('button', { name: /reject/i }).click();
      await expect.poll(() => mock.db.calls.some((c) => c.path === '/rest/v1/rpc/reject_agent_proposal')).toBe(true);
      expect(mock.apiCalls('agent-approve')).toHaveLength(0);
    });

    test('Refresh prices calls the function and shows the result', async ({ page, mock }) => {
      await page.goto('/agents');
      await page.getByRole('button', { name: /refresh prices/i }).click();
      await expect(page.getByText(/42/)).toBeVisible();
      expect(mock.apiCalls('refresh-prices')).toHaveLength(1);
    });
  });
});
