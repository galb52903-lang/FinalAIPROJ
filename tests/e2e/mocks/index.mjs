// The e2e test fixture: `mock` wires Supabase + /api mocks into the context, blocks Claude and GitHub, and
// fails the test if the app ever reaches a forbidden host or an unmocked Supabase route.
import { test as base, expect } from 'playwright/test';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { makeState, installSupabaseMock, signInAs } from './supabase.mjs';
import { makeApiState, installApiMock, installAgentRpcs, installMarketplaceRpcs } from './api.mjs';
import { users, SUPABASE_ORIGIN } from './fixtures.mjs';

export { expect, users };
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** True when the page module exists (pages are still being written; specs for missing ones are fixme). */
export const pageExists = (name) => existsSync(join(ROOT, 'public', 'js', 'pages', `${name}.js`));

export const test = base.extend({
  mock: async ({ context }, use) => {
    // Lowest priority (registered first, so it runs last): nothing may leave the machine. Anything that is not the
    // local server, a data: URL or a mocked host is aborted and recorded, and the test fails below.
    const escaped = [];
    await context.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if (['localhost', '127.0.0.1'].includes(u.hostname) || !/^https?:$/.test(u.protocol)) return route.fallback();
      escaped.push(route.request().method() + ' ' + route.request().url());
      return route.abort('blockedbyclient');
    });
    const db = makeState();
    const api = makeApiState();
    // The browser config is always the dummy one, whoever built public/config.js last (other agents rebuild it with
    // their own dummy project). Registered after the catch-all so it wins.
    await context.route('**/config.js', (route) => route.fulfill({ contentType: 'text/javascript', headers: { 'cache-control': 'no-store' },
      body: `export const SUPABASE_URL = ${JSON.stringify(SUPABASE_ORIGIN)};\nexport const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";\nexport const BUILD_ID = "e2e";\n` }));
    installAgentRpcs(db, api);
    installMarketplaceRpcs(db);
    await installSupabaseMock(context, db);
    await installApiMock(context, api, db);
    const mock = {
      db, api,
      /** Sign in before navigating: seeds a supabase-js session and the matching profile row. */
      signInAs: (user) => signInAs(context, db, user),
      /** Calls to /api/<name> so far. */
      apiCalls: (name) => api.calls.filter((c) => c.path === `/api/${name}`),
    };
    await use(mock);
    expect(escaped, 'requests that tried to reach the real network (every external host must be mocked)').toEqual([]);
    expect([...(db.hosts ?? [])].filter((o) => o !== SUPABASE_ORIGIN), 'Supabase host other than the one in config.js/mocks').toEqual([]);
    expect(api.forbidden, 'the app must never call Claude, GitHub, BLS or Open-Meteo directly').toEqual([]);
    expect(db.unhandled, 'unmocked Supabase calls (add a mock or fix the page)').toEqual([]);
  },
});

/** axe scan with Circlo's tags. Fails on serious or critical violations and prints them. */
export async function expectNoSeriousA11y(page, label, { exclude = [] } = {}) {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
  for (const sel of exclude) builder = builder.exclude(sel);
  const { violations } = await builder.analyze();
  const bad = violations.filter((v) => ['serious', 'critical'].includes(v.impact));
  const report = bad.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
  expect(report, `axe serious/critical on ${label}`).toEqual([]);
}
