// Circlo end-to-end config (Tess). Run: npm run test:e2e  (= playwright test --trace off --config tests/e2e/playwright.config.mjs)
// Projects: Pixel 7 (Chromium), iPhone 13 and desktop. This container has Chromium only, so the iPhone project
// uses the iPhone 13 viewport, touch and user agent on Chromium. Set E2E_WEBKIT=1 (CI or a Mac with WebKit
// installed) to run it on real WebKit. Service workers are blocked so page.route() sees every request;
// the offline test lives in its own spec and turns them back on.
import { defineConfig, devices } from 'playwright/test';

const PORT = Number(process.env.E2E_PORT || 4173);
const iphone = process.env.E2E_WEBKIT === '1' ? devices['iPhone 13'] : { ...devices['iPhone 13'], defaultBrowserType: 'chromium' };

export default defineConfig({
  testDir: './specs',
  outputDir: '../../test-results',
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', trace: 'off' },
  webServer: {
    // Dummy publishable values only. The build writes public/config.js (gitignored) and public/data/*.json.
    command: 'npm run build && node tests/e2e/serve.mjs',
    cwd: '../..',
    env: {
      SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
      E2E_PORT: String(PORT),
    },
    url: `http://localhost:${PORT}/manifest.webmanifest`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [
    { name: 'pixel-7', use: { ...devices['Pixel 7'] } },
    { name: 'iphone-13', use: { ...iphone } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } },
  ],
});
