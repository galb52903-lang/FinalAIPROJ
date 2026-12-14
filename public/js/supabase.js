// The browser's one Supabase client (docs/architecture-plan.md section 4). It holds only the project URL and
// the PUBLISHABLE key, both from /config.js, which scripts/build.mjs writes from Netlify environment
// variables at build time (decision 0015). supabase-js is vendored and pinned in public/vendor/.
//
// getClient() is synchronous and returns the same client every time, so `getClient().from(...)` works.
import { createClient } from '../vendor/supabase-js.mjs';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../config.js';
import { makeClient } from './lib/supabase-options.js';
import { createDemoClient } from './demo/client.js';

let client = null;

/** True when the site was built without Supabase settings: the app runs on sample data (js/demo/). */
export const DEMO_MODE = !SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY;

export function getClient() {
  client ??= DEMO_MODE ? createDemoClient() : makeClient(createClient, { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY });
  return client;
}
