// The e2e test fixture: `mock` wires Supabase + /api mocks into the context, blocks Claude and GitHub, and
// fails the test if the app ever reaches a forbidden host or an unmocked Supabase route.
import { test as base, expect } from 'playwright/test';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { makeState, installSupabaseMock, signInAs } from './supabase.mjs';
import { makeApiState, installApiMock, installAgentRpcs } from './api.mjs';
import { users } from './fixtures.mjs';

export { expect, users };
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** True when the page module exists (pages are still being written; specs for missing ones are fixme). */
export const pageExists = (name) => existsSync(join(ROOT, 'public', 'js', 'pages', `${name}.js`));

export const test = base.extend({
  mock: async ({ context }, use) => {
    const db = makeState();
    const api = makeApiState();
    installAgentRpcs(db, api);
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
