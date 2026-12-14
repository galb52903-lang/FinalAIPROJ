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
  // an unknown module path fails here rather than crashing below
  const targets = { '../ui/components.js': 'js/ui/components.js', '../ui/format.js': 'js/ui/format.js', '../auth.js': 'js/auth.js', '../data/listings.js': 'js/data/listings.js',
    '../data/review.js': 'js/data/review.js', '../lib/prescreen.js': 'js/lib/prescreen.js' };
  for (const f of ['js/pages/review.js', 'js/pages/policy.js']) {
    for (const m of read(f).matchAll(/import \{([^}]+)\} from '([^']+)'/g)) {
      const names = m[1].split(',').map((s) => s.trim()).filter(Boolean);
      assert.ok(targets[m[2]], `${f}: add ${m[2]} to the import check`);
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

// Wren's screen review (fix wave)
test('report sheet: policy link opens in a new tab; "Something else" labels details as required', async () => {
  const src = read('js/lib/report.js');
  assert.match(src, /h\('a', \{ href: '\/policy', target: '_blank', rel: 'noopener noreferrer' \}/);
  assert.match(src, /opens in a new tab/);
  const { REPORT_COPY } = await import('../../public/js/lib/report.js');
  assert.equal(REPORT_COPY.noteLabelRequired, 'Details (required)');
  assert.match(src, /reasonSel\.value\(\) === 'other'/);
});

test('review page: titled button labels, no focus move on select change, readable values, prefilled publish note', async () => {
  const src = read('js/pages/review.js');
  assert.match(src, /'aria-label': `Publish \$\{l\.title\}`/);
  assert.match(src, /'aria-label': `Reject \$\{l\.title\}`/);
  const handler = src.slice(src.indexOf("template.input.addEventListener('change'"), src.indexOf('});', src.indexOf("template.input.addEventListener('change'")));
  assert.ok(handler.length > 0);
  assert.doesNotMatch(handler, /\.focus\(/, 'changing the reason must not move focus (WCAG 3.2.2)');
  assert.match(src, /qty\(l\.quantity, l\.unit\)/);
  assert.match(src, /conditionLabel\(l\.condition\)/);
  assert.doesNotMatch(src, /\$\{l\.quantity\} \$\{l\.unit\}/);
  assert.match(src, /PUBLISH_NOTE_DEFAULT = 'Checked photos and description\.'/);
  assert.match(src, /value: PUBLISH_NOTE_DEFAULT/);
});

test('no doubled page padding; policy tells suppliers where the reviewer note is', () => {
  for (const f of ['js/pages/review.js', 'js/pages/policy.js']) assert.doesNotMatch(read(f), /class: '(?:[^']* )?page(?: [^']*)?'/, f);
  assert.match(read('js/pages/policy.js'), /reviewer’s note under My listings/);
});
