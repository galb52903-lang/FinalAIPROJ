// The browser pre-screen (public/js/lib/prescreen.js) must give the same answer as the database function
// public.listing_text_needs_review (migration ..._listings_needs_moderation.sql). Owner: trust-safety (Ruth).
// Extends tests/db/prescreen-sync.test.mjs (word lists) with: the same regex, the same answers on an edge
// corpus, and, when a local Postgres is installed, the real SQL function on the same corpus.
// Run: node --test tests/unit/prescreen-sync.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, mkdtempSync, rmSync, chownSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prescreen, prescreenReasons, PRESCREEN_WORDS, PROHIBITED, listingText, listingNeedsReview } from '../../public/js/lib/prescreen.js';
import { PROHIBITED as KNOWLEDGE } from '../../knowledge/trust-safety-expert/examples/prescreen.mjs';

const dir = new URL('../../supabase/migrations/', import.meta.url);
// The LATEST migration that (re)defines the function is the live one (create or replace in a later file wins).
const FN = /create (?:or replace )?function public\.listing_text_needs_review/;
const file = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
  .filter((f) => FN.test(readFileSync(new URL(f, dir), 'utf8'))).pop();
const sql = readFileSync(new URL(file, dir), 'utf8');
const start = sql.search(FN);
const fnSql = sql.slice(start, sql.indexOf('$$;', start) + 3).replace(/^create function/, 'create or replace function');
// The regex is the concatenation of the quoted literals after "~ (".
const sqlRegexSource = [...fnSql.slice(fnSql.indexOf('~ (')).matchAll(/'([^']*)'/g)].map((m) => m[1]).join('');
const sqlRegex = new RegExp(sqlRegexSource);
const normalizes = /regexp_replace\(coalesce\(lower\(p_text\), ''\), '\\s\+', ' ', 'g'\)/.test(fnSql);
// Model of the SQL in JS, used where no Postgres is installed: ASCII whitespace (see prescreen.js).
const PG_SPACE = /[\t\n\v\f\r ]+/g;
// Unicode spaces above U+07FF: Postgres 16's '\s' answer for these is not deterministic (byte-identical
// strings matched in one query and not in another), so they are not compared for equality. Handoff to
// Dana: replace '\s+' with an explicit bracket of literal characters; then move these into CORPUS.
const UNSTABLE_SPACES = [0x1680, 0x2000, 0x2006, 0x2008, 0x200a, 0x2028, 0x2029, 0x205f, 0x3000];
const sqlLike = (t) => sqlRegex.test(normalizes ? (t ?? '').toLowerCase().replace(PG_SPACE, ' ') : (t ?? '').toLowerCase());

const CORPUS = [
  '', '40 wooden pallets, good condition', 'HDPE offcuts, 1,200 lbs', 'Structural steel I-beams, 20 ft',
  'Acrylic sheets, protective film still on', 'acid-free paper rolls', 'ACID', 'nonacid', 'acid2', '2acid', '_acid_',
  'x-acid', 'Box of used lithium batteries', 'battery', "battery's terminals", 'Batteries', 'batteriess',
  '4 drums of unknown liquid', 'drumss', 'drum.', 'drum\nset', 'Old 9x9 tile from a 1960s floor', '9x9 tiles',
  'spray can', 'spray cans', 'spray\ncan', 'spray  can', 'aerosol', 'e-waste', 'ewaste', 'E-Waste pallets',
  'lead-acid', 'lead acid', 'Lead paint chips', 'monitors', 'monitoring equipment', 'CRT', 'crts', 'crtx',
  'Used pallets, a few oily stains', 'used oil', 'contaminated', 'uncontaminated', 'sludge',
  'popcorn ceiling', 'railroad ties', 'railroad tie.', 'CCA treated lumber', 'cca-treated',
  'medical waste', 'sharps', 'syringes', 'thermostats', 'cfl bulbs', 'mercury', 'fluorescent tubes',
  'café acid', 'Ácido', 'naïve solvent', 'solventé', 'résumé drum', '🧪 acid', 'tote of', 'totes of',
  'pesticides', 'herbicide', 'insecticides', 'asbestos', 'vermiculite', 'circuit boards', 'chemical-free',
  'bleach', 'bleached cotton', 'caustic soda', 'thinner', 'thinners', 'acetone', 'barrels', 'creosote',
  // whitespace inside multi-word phrases (migration 20261215120100 collapses \s+ to one space)
  'spray\ncan', 'spray  can', 'used\toil', 'tote \r\n of', 'unknown\vliquid', 'medical\fwaste',
  // stable in Postgres: not whitespace (no-break spaces, NEL, BOM), so these phrases do not join
  ...[0x85, 0xa0, 0x2007, 0x202f, 0xfeff].map((c) => `spray${String.fromCodePoint(c)}can`),
];

test('browser word list equals the SQL list and the knowledge example list', () => {
  const sqlWords = sqlRegexSource.match(/\(\^\|\[\^a-z0-9\]\)\((.*)\)s\?\(\[\^a-z0-9\]\|\$\)$/)[1].split('|');
  assert.deepEqual([...PRESCREEN_WORDS].sort(), [...sqlWords].sort());
  assert.deepEqual(PROHIBITED.map((p) => p.reason), KNOWLEDGE.map((p) => p.reason));
  assert.deepEqual([...PRESCREEN_WORDS].sort(), KNOWLEDGE.flatMap((p) => p.words).sort());
});

test('browser regex has the same shape as the SQL regex', () => {
  assert.equal(sqlRegexSource, `(^|[^a-z0-9])(${PRESCREEN_WORDS.join('|')})s?([^a-z0-9]|$)`);
});

test('browser prescreen gives the SQL answer on the edge corpus', () => {
  for (const t of CORPUS) assert.equal(prescreen(t), sqlLike(t), JSON.stringify(t));
  assert.equal(prescreen(null), false);
  assert.equal(prescreen(undefined), false);
});

test('known answers (the rules, not just agreement)', () => {
  for (const t of ['40 wooden pallets, good condition', 'Acrylic sheets, protective film still on', 'nonacid', 'uncontaminated', 'monitoring equipment']) {
    assert.equal(prescreen(t), false, t);
  }
  for (const t of ['acid-free paper rolls', 'spray\ncan', 'Batteries', 'e-waste', 'railroad ties', 'Used pallets, a few oily stains']) {
    assert.equal(prescreen(t), true, t);
  }
  assert.deepEqual(prescreenReasons('4 drums of unknown liquid'), ['Unknown container contents']);
  assert.deepEqual(prescreenReasons('Lithium batteries and an old CRT monitor'), ['Batteries (universal waste)', 'Electronics']);
  assert.deepEqual(prescreenReasons('Clean cardboard'), []);
});

test('the live SQL normalizes whitespace, and so does the browser', () => {
  assert.ok(normalizes, `${file} must collapse whitespace with regexp_replace(..., '\\s+', ' ', 'g')`);
  assert.match(file, /^\d{14}_/);
});

// Was a known gap until migration 20261215120100_review_fixes: now both copies must match these.
test('phrases split by newlines, tabs or several spaces are matched', () => {
  for (const t of ['spray\ncan', 'spray  can', 'used\toil', 'Tote \r\n of paint', 'UNKNOWN\n\nLIQUID', 'circuit\v\fboard', 'railroad \t ties']) {
    assert.equal(prescreen(t), true, JSON.stringify(t));
    assert.equal(sqlLike(t), true, JSON.stringify(t));
  }
  assert.deepEqual(prescreenReasons('2 boxes of spray\ncans'), ['Aerosol cans']);
  // No-break spaces are not whitespace to Postgres, so neither copy joins on them (checked on real Postgres below).
  assert.equal(prescreen('spray\u00a0can'), false);
  // Unstable in Postgres (see UNSTABLE_SPACES): the browser does not join on them either. The AI check and
  // the database trigger still apply; this only means the sell page shows no early notice.
  for (const c of UNSTABLE_SPACES) assert.equal(prescreen(`spray${String.fromCodePoint(c)}can`), false, c.toString(16));
});

test('listingText joins the trigger fields like concat_ws (nulls skipped)', () => {
  assert.equal(listingText({ category: 'wood', subtype: null, title: 'Pallets', description: undefined }), 'wood Pallets');
  assert.equal(listingNeedsReview({ category: 'metal', subtype: 'drums', title: 'Steel', description: null }), true);
  assert.equal(listingNeedsReview({ category: 'wood', title: 'Pallets' }), false);
});

// Real Postgres, same as tests/db/run-db-tests.sh uses. Skipped when no local Postgres is installed.
const pgRoot = '/usr/lib/postgresql';
const pgBin = existsSync(pgRoot) ? readdirSync(pgRoot).sort((a, b) => Number(a) - Number(b)).map((v) => join(pgRoot, v, 'bin')).pop() : null;
test('the real SQL function agrees with the browser on the corpus', { skip: pgBin ? false : 'no local Postgres' }, () => {
  const data = mkdtempSync(join(tmpdir(), 'circlo-pg-'));
  const sock = mkdtempSync(join(tmpdir(), 'circlo-sock-'));
  const root = process.getuid?.() === 0;
  const run = (bin, args) => (root
    ? execFileSync('runuser', ['-u', 'postgres', '--', join(pgBin, bin), ...args], { encoding: 'utf8' })
    : execFileSync(join(pgBin, bin), args, { encoding: 'utf8' }));
  if (root) { chownSync(data, ...uidGid('postgres')); chownSync(sock, ...uidGid('postgres')); }
  try {
    run('initdb', ['-D', data, '-U', 'postgres', '-E', 'UTF8', '--locale=C.UTF-8']);
    run('pg_ctl', ['-D', data, '-o', `-k ${sock} -c listen_addresses=''`, '-l', join(data, 'log'), '-w', 'start']);
    const rows = CORPUS.map((t, i) => `(${i}, convert_from(decode('${Buffer.from(t, 'utf8').toString('hex')}', 'hex'), 'UTF8'))`).join(',\n');
    const script = `${fnSql}\nselect i, public.listing_text_needs_review(t) from (values ${rows}) v(i, t) order by i;\nselect public.listing_text_needs_review(null);\n`;
    const scriptFile = join(sock, 'q.sql');
    writeFileSync(scriptFile, script);
    if (root) chownSync(scriptFile, ...uidGid('postgres'));
    const out = run('psql', ['-h', sock, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '\t', '-f', scriptFile]);
    const lines = out.trim().split('\n').filter((l) => /^(\d+\t)?[tf]$/.test(l));
    const byIndex = new Map(lines.filter((l) => l.includes('\t')).map((l) => { const [i, v] = l.split('\t'); return [Number(i), v === 't']; }));
    assert.equal(byIndex.size, CORPUS.length);
    CORPUS.forEach((t, i) => assert.equal(prescreen(t), byIndex.get(i), `SQL and browser differ on ${JSON.stringify(t)} [${[...t].map((c) => c.codePointAt(0).toString(16)).join(" ")}]`));
    assert.equal(lines.at(-1), 'f', 'null text is not flagged');
  } finally {
    try { run('pg_ctl', ['-D', data, 'stop', '-m', 'immediate']); } catch { /* already stopped */ }
    rmSync(data, { recursive: true, force: true });
    rmSync(sock, { recursive: true, force: true });
  }
});

function uidGid(user) {
  const line = readFileSync('/etc/passwd', 'utf8').split('\n').find((l) => l.startsWith(`${user}:`));
  const [, , uid, gid] = line.split(':');
  return [Number(uid), Number(gid)];
}
