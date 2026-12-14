// The SQL hazard prescreen (supabase/migrations/..._listings_needs_moderation.sql,
// listing_text_needs_review) must use exactly the words of trust-safety's prescreen.mjs.
// Run: node --test tests/db/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PROHIBITED } from '../../knowledge/trust-safety-expert/examples/prescreen.mjs';

const dir = new URL('../../supabase/migrations/', import.meta.url);
const file = readdirSync(dir).find((f) => f.endsWith('_listings_needs_moderation.sql'));
const sql = readFileSync(new URL(file, dir), 'utf8');

test('SQL prescreen word list equals prescreen.mjs', () => {
  const body = sql.slice(sql.indexOf('create function public.listing_text_needs_review'), sql.indexOf('$$;', sql.indexOf('listing_text_needs_review')));
  const words = [...body.matchAll(/\|\| '\|?([^']+)'/g)].map((m) => m[1]).filter((s) => !s.startsWith(')')).flatMap((s) => s.split('|')).filter(Boolean);
  const expected = PROHIBITED.flatMap((p) => p.words);
  assert.deepEqual([...new Set(words)].sort(), [...new Set(expected)].sort());
});

test('no migration mentions a Supabase secret key or service_role', () => {
  for (const f of readdirSync(dir)) {
    const text = readFileSync(new URL(f, dir), 'utf8');
    assert.doesNotMatch(text, /sb_secret_|service_role\b/i, f);
  }
});
