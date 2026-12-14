// Static checks for the review and policy pages and the report sheet (Ruth). No DOM in node, so these
// check what can go wrong without one: unsafe HTML sinks, imports that do not exist, and policy copy that
// would leak the pre-screen keywords. Playwright (Tess) covers the rendered pages.
// Run: node --test tests/unit/trust-safety-pages.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRESCREEN_WORDS, PROHIBITED_ITEMS, DECLARATION_TEXT, REVIEW_NOTICE } from '../../public/js/lib/prescreen.js';

const read = (p) => readFileSync(new URL(`../../public/${p}`, import.meta.url), 'utf8');
const FILES = ['js/pages/review.js', 'js/pages/policy.js', 'js/lib/report.js', 'js/data/review.js', 'js/lib/prescreen.js'];

test('no HTML string sinks in trust-safety files', () => {
  for (const f of FILES) assert.doesNotMatch(read(f), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/, f);
});

test('every named import from components.js, auth.js and data modules exists', () => {
  const exportsOf = (p) => new Set([...read(p).matchAll(/export (?:async )?(?:function|const|class) (\w+)/g)].map((m) => m[1]));
  const targets = { '../ui/components.js': 'js/ui/components.js', '../auth.js': 'js/auth.js', '../data/listings.js': 'js/data/listings.js',
    '../data/review.js': 'js/data/review.js', '../lib/prescreen.js': 'js/lib/prescreen.js' };
  for (const f of ['js/pages/review.js', 'js/pages/policy.js']) {
    for (const m of read(f).matchAll(/import \{([^}]+)\} from '([^']+)'/g)) {
      const names = m[1].split(',').map((s) => s.trim()).filter(Boolean);
      const have = exportsOf(targets[m[2]]);
      for (const n of names) assert.ok(have.has(n), `${f}: ${n} is not exported by ${m[2]}`);
    }
  }
  const report = read('js/lib/report.js');
  const comps = exportsOf('js/ui/components.js');
  for (const n of report.match(/const \[\{([^}]+)\}, auth\]/)[1].split(',').map((s) => s.trim())) assert.ok(comps.has(n), `report.js: ${n}`);
});

test('the AI reason is labelled unverified on the review page', () => {
  const page = read('js/pages/review.js');
  assert.match(page, /AI_REASON_LABEL/);
  assert.match(read('js/data/review.js'), /'Reported by the AI check \(unverified\)'/);
});

test('policy copy names categories but never the pre-screen keyword list', () => {
  const copy = [read('js/pages/policy.js').replace(/^\s*\/\/.*$/gm, ''), ...PROHIBITED_ITEMS.map((i) => `${i.title} ${i.why}`), REVIEW_NOTICE].join('\n').toLowerCase();
  assert.doesNotMatch(read('js/pages/policy.js'), /PRESCREEN_WORDS|PROHIBITED\b|prescreenReasons/);
  // Category names (for example "medical waste") must appear: suppliers need to know the rules. What must
  // not appear is how the automatic check works: no keyword lists, no "the check looks for the word…".
  assert.doesNotMatch(copy, /keyword|trigger word|the word "|exact words|matching words|whole word/);
  assert.ok(PRESCREEN_WORDS.length > 0);
  assert.equal(PROHIBITED_ITEMS.length, 12);
  assert.equal(DECLARATION_TEXT, 'This material is not hazardous waste, universal waste, or regulated chemical waste.');
  assert.doesNotMatch(REVIEW_NOTICE, /suspicious|violat|illegal|fraud/i);
});
