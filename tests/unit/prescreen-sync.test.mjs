// The browser pre-screen (public/js/lib/prescreen.js) must give the same answer as the database function
// public.listing_text_needs_review, as defined by the LATEST migration that (re)creates it.
// Owner: trust-safety (Ruth). Extends tests/db/prescreen-sync.test.mjs (word lists) with: the same keyword
// regex, the same whitespace list, the same answers on an edge corpus, and, when a local Postgres is
// installed, the real SQL function on that corpus through two evaluation paths.
// Run: node --test tests/unit/prescreen-sync.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, mkdtempSync, rmSync, chownSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prescreen, prescreenReasons, PRESCREEN_WORDS, PROHIBITED, listingText, listingNeedsReview, WHITESPACE_CODEPOINTS }
  from '../../public/js/lib/prescreen.js';
import { PROHIBITED as KNOWLEDGE } from '../../knowledge/trust-safety-expert/examples/prescreen.mjs';

// ---------- the live SQL definition ----------
const dir = new URL('../../supabase/migrations/', import.meta.url);
const FN = /create (?:or replace )?function public\.listing_text_needs_review/;
const file = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
  .filter((f) => FN.test(readFileSync(new URL(f, dir), 'utf8'))).pop();
const sql = readFileSync(new URL(file, dir), 'utf8');
const start = sql.search(FN);
const fnSql = sql.slice(start, sql.indexOf('$$;', start) + 3).replace(/^create function/, 'create or replace function');

// Keyword regex: the concatenation of the quoted literals after "~ (".
const sqlRegexSource = [...fnSql.slice(fnSql.indexOf('~ (')).matchAll(/'([^']*)'/g)].map((m) => m[1]).join('');
const sqlRegex = new RegExp(sqlRegexSource);

// Whitespace list: regexp_replace(coalesce(lower(p_text), ''), '[' || E' \t\n\r\f' || chr(11) || … || ']+', ' ', 'g')
const ESC = { t: 0x09, n: 0x0a, r: 0x0d, f: 0x0c, b: 0x08 }; // Postgres escape strings have no \v
function sqlWhitespace(fn) {
  const m = fn.match(/regexp_replace\(\s*coalesce\(lower\(p_text\), ''\),\s*'\['\s*\|\|([\s\S]*?)\|\|\s*'\]\+',\s*' ',\s*'g'\)/);
  if (!m) return null;
  const cps = [];
  for (const part of m[1].split('||').map((x) => x.trim()).filter(Boolean)) {
    let mm;
    if ((mm = part.match(/^chr\((\d+)\)$/))) cps.push(Number(mm[1]));
    else if ((mm = part.match(/^E'(.*)'$/))) {
      const body = mm[1];
      for (let i = 0; i < body.length; i += 1) {
        if (body[i] === '\\') { i += 1; if (!(body[i] in ESC)) throw new Error(`unexpected escape \\${body[i]}`); cps.push(ESC[body[i]]); }
        else cps.push(body.codePointAt(i));
      }
    } else throw new Error(`unexpected part in the SQL whitespace list: ${part}`);
  }
  return cps;
}
const SQL_SPACES = sqlWhitespace(fnSql);

// A JS model of the SQL, built only from the SQL text (used for the corpus check without Postgres).
const SQL_SPACE_RE = new RegExp(`[${(SQL_SPACES || []).map((c) => `\\u{${c.toString(16)}}`).join('')}]+`, 'gu');
const sqlLike = (t) => sqlRegex.test((t ?? '').toLowerCase().replace(SQL_SPACE_RE, ' '));

// Characters tried between "spray" and "can": every listed one, plus neighbours and look-alikes that are not listed.
const SPACE_PROBES = [...new Set([...WHITESPACE_CODEPOINTS, 0x08, 0x1c, 0x1d, 0x1e, 0x1f, 0x85, 0x180e, 0x1fff,
  0x200b, 0x200c, 0x200d, 0x2027, 0x202a, 0x205e, 0x2060, 0x2fff, 0x3001, 0xfefe, 0xff00])];

const CORPUS = [
  '', '40 wooden pallets, good condition', 'HDPE offcuts, 1,200 lbs', 'Structural steel I-beams, 20 ft',
  'Acrylic sheets, protective film still on', 'acid-free paper rolls', 'ACID', 'nonacid', 'acid2', '2acid', '_acid_',
  'x-acid', 'Box of used lithium batteries', 'battery', "battery's terminals", 'Batteries', 'batteriess',
  '4 drums of unknown liquid', 'drumss', 'drum.', 'drum\nset', 'Old 9x9 tile from a 1960s floor', '9x9 tiles',
  'spray can', 'spray cans', 'aerosol', 'e-waste', 'ewaste', 'E-Waste pallets',
  'lead-acid', 'lead acid', 'Lead paint chips', 'monitors', 'monitoring equipment', 'CRT', 'crts', 'crtx',
  'Used pallets, a few oily stains', 'used oil', 'contaminated', 'uncontaminated', 'sludge',
  'popcorn ceiling', 'railroad ties', 'railroad tie.', 'CCA treated lumber', 'cca-treated',
  'medical waste', 'sharps', 'syringes', 'thermostats', 'cfl bulbs', 'mercury', 'fluorescent tubes',
  'café acid', 'Ácido', 'naïve solvent', 'solventé', 'résumé drum', '🧪 acid', 'tote of', 'totes of',
  'pesticides', 'herbicide', 'insecticides', 'asbestos', 'vermiculite', 'circuit boards', 'chemical-free',
  'bleach', 'bleached cotton', 'caustic soda', 'thinner', 'thinners', 'acetone', 'barrels', 'creosote',
  // runs and mixes of whitespace inside multi-word phrases
  'spray\ncan', 'spray  can', 'used\toil', 'tote \r\n of', 'unknown\vliquid', 'medical\fwaste',
  'popcorn 　 ceiling', 'lead  paint', 'circuit﻿board', 'used​oil', 'used​ oil',
  // one probe per whitespace candidate
  ...SPACE_PROBES.map((c) => `spray${String.fromCodePoint(c)}can`),
];

// ---------- tests ----------
test('browser word list equals the SQL list and the knowledge example list', () => {
  const sqlWords = sqlRegexSource.match(/\(\^\|\[\^a-z0-9\]\)\((.*)\)s\?\(\[\^a-z0-9\]\|\$\)$/)[1].split('|');
  assert.deepEqual([...PRESCREEN_WORDS].sort(), [...sqlWords].sort());
  assert.deepEqual(PROHIBITED.map((p) => p.reason), KNOWLEDGE.map((p) => p.reason));
  assert.deepEqual([...PRESCREEN_WORDS].sort(), KNOWLEDGE.flatMap((p) => p.words).sort());
});

test('browser keyword regex has the same shape as the SQL regex', () => {
  assert.equal(sqlRegexSource, `(^|[^a-z0-9])(${PRESCREEN_WORDS.join('|')})s?([^a-z0-9]|$)`);
});

test('the browser whitespace list is exactly the SQL list (U+200B excluded)', () => {
  assert.ok(SQL_SPACES, `${file}: could not find the whitespace bracket in listing_text_needs_review`);
  assert.equal(new Set(SQL_SPACES).size, SQL_SPACES.length, 'no duplicates in the SQL list');
  assert.deepEqual([...SQL_SPACES].sort((x, y) => x - y), [...WHITESPACE_CODEPOINTS].sort((x, y) => x - y));
  assert.ok(!WHITESPACE_CODEPOINTS.includes(0x200b), 'U+200B is deliberately not whitespace');
  assert.match(file, /^\d{14}_/);
});

test('the browser regex collapses exactly the listed characters (every BMP code point)', () => {
  const listed = new Set(WHITESPACE_CODEPOINTS);
  for (let c = 0; c <= 0xffff; c += 1) {
    if (c >= 0xd800 && c <= 0xdfff) continue; // lone surrogates are not text
    assert.equal(prescreen(`spray${String.fromCharCode(c)}can`), listed.has(c), `U+${c.toString(16).padStart(4, '0')}`);
  }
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

// Was a known gap until migrations 20261215120100 and 20261215120200: both copies must match these.
test('phrases split by any listed whitespace, or runs of it, are matched', () => {
  for (const t of ['spray\ncan', 'spray  can', 'used\toil', 'Tote \r\n of paint', 'UNKNOWN\n\nLIQUID', 'circuit\v\fboard',
    'railroad \t ties', 'popcorn 　 ceiling', 'lead  paint', 'circuit﻿board', 'spray can']) {
    assert.equal(prescreen(t), true, JSON.stringify(t));
    assert.equal(sqlLike(t), true, JSON.stringify(t));
  }
  for (const c of WHITESPACE_CODEPOINTS) assert.equal(prescreen(`spray${String.fromCodePoint(c)}can`), true, c.toString(16));
  assert.deepEqual(prescreenReasons('2 boxes of spray\ncans'), ['Aerosol cans']);
  // U+200B is not in the list: "used​oil" stays one token. The AI check and human review still apply.
  assert.equal(prescreen('spray​can'), false);
  assert.equal(prescreen('used​oil'), false);
});

test('listingText joins the trigger fields like concat_ws (nulls skipped)', () => {
  assert.equal(listingText({ category: 'wood', subtype: null, title: 'Pallets', description: undefined }), 'wood Pallets');
  assert.equal(listingNeedsReview({ category: 'metal', subtype: 'drums', title: 'Steel', description: null }), true);
  assert.equal(listingNeedsReview({ category: 'wood', title: 'Pallets' }), false);
});

// ---------- real Postgres (UTF8, C.UTF-8, as tests/db/run-db-tests.sh); skipped without a local Postgres ----------
const pgRoot = '/usr/lib/postgresql';
const pgBin = existsSync(pgRoot) ? readdirSync(pgRoot).sort((a, b) => Number(a) - Number(b)).map((v) => join(pgRoot, v, 'bin')).pop() : null;
test('the real SQL function agrees with the browser on the corpus (two evaluation paths)', { skip: pgBin ? false : 'no local Postgres' }, () => {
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
    // Text goes in as hex so control characters and BOMs survive the trip.
    const hex = (t) => `convert_from(decode('${Buffer.from(t, 'utf8').toString('hex')}', 'hex'), 'UTF8')`;
    const rows = CORPUS.map((t, i) => `(${i}, ${hex(t)})`).join(',\n');
    // Path A: values computed in the query. Path B: a table column, as the trigger sees a row.
    const script = `${fnSql}
create table corpus (i int primary key, t text);
insert into corpus values ${rows};
select 'A', i, public.listing_text_needs_review(t) from (values ${rows}) v(i, t) order by i;
select 'B', i, public.listing_text_needs_review(t) from corpus order by i;
select 'N', -1, public.listing_text_needs_review(null);
`;
    const scriptFile = join(sock, 'q.sql');
    writeFileSync(scriptFile, script);
    if (root) chownSync(scriptFile, ...uidGid('postgres'));
    const out = run('psql', ['-h', sock, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '\t', '-f', scriptFile]);
    const got = { A: new Map(), B: new Map(), N: new Map() };
    for (const line of out.split('\n')) {
      const m = line.match(/^([ABN])\t(-?\d+)\t([tf])$/);
      if (m) got[m[1]].set(Number(m[2]), m[3] === 't');
    }
    for (const path of ['A', 'B']) {
      assert.equal(got[path].size, CORPUS.length, `path ${path} returned every row`);
      CORPUS.forEach((t, i) => assert.equal(prescreen(t), got[path].get(i),
        `path ${path}: SQL and browser differ on ${JSON.stringify(t)} [${[...t].map((c) => c.codePointAt(0).toString(16)).join(' ')}]`));
    }
    assert.equal(got.N.get(-1), false, 'null text is not flagged');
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
