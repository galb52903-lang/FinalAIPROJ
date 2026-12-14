// Owner: security-engineer. Validates scripts/_headers.template, the generated public/_headers, and
// (when present) scripts/build.mjs's renderHeaders() and the generated public/config.js (decision 0015).
// Run: node --test tests/unit/headers.test.mjs   (no network, no secrets)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TEMPLATE = path.join(ROOT, 'scripts/_headers.template');
const GENERATED = path.join(ROOT, 'public/_headers');
const BUILD = path.join(ROOT, 'scripts/build.mjs');
const CONFIG = path.join(ROOT, 'public/config.js');
const PLACEHOLDER = '__SUPABASE_ORIGIN__';
const SAMPLE_ORIGIN = 'https://abcdefghijklmnopqrst.supabase.co';
// One Supabase project origin: https, lowercase ref, no port, path, wildcard, quote, space or ';'.
const ORIGIN_RE = /^https:\/\/[a-z0-9]{8,40}\.supabase\.co$/;

const exists = (p) => access(p).then(() => true, () => false);

// ---------- parser for Netlify's _headers syntax (a path line, then indented "Name: value" lines) ----------
export function parseHeaders(text) {
  const rules = [];
  let current = null;
  text.split(/\r?\n/).forEach((raw, i) => {
    if (raw.trim() === '' || raw.trim().startsWith('#')) return;
    if (!/^\s/.test(raw)) {
      assert.match(raw, /^\/\S*$/, `line ${i + 1}: a path line must start with "/" and have no spaces`);
      current = { path: raw.trim(), headers: [] };
      rules.push(current);
      return;
    }
    assert.ok(current, `line ${i + 1}: header before any path`);
    const m = raw.trim().match(/^([A-Za-z0-9-]+):\s*(.+)$/);
    assert.ok(m, `line ${i + 1}: expected "Name: value"`);
    current.headers.push({ name: m[1].toLowerCase(), value: m[2].trim() });
  });
  return rules;
}

export function parseCsp(value) {
  const out = new Map();
  for (const part of value.split(';').map((s) => s.trim()).filter(Boolean)) {
    const [name, ...sources] = part.split(/\s+/);
    assert.ok(!out.has(name), `CSP directive ${name} appears twice`);
    out.set(name, sources);
  }
  return out;
}

const header = (rule, name) => rule.headers.filter((h) => h.name === name).map((h) => h.value);

// ---------- the checks shared by the template and every generated file ----------
function checkRules(rules, origin) {
  const paths = rules.map((r) => r.path);
  assert.equal(new Set(paths).size, paths.length, 'each path appears once');
  const all = rules.find((r) => r.path === '/*');
  assert.ok(all, 'a /* rule exists');

  for (const r of rules) {
    const names = r.headers.map((h) => h.name);
    assert.equal(new Set(names).size, names.length, `${r.path}: no header name repeated (Netlify would join them)`);
    for (const banned of ['access-control-allow-origin', 'set-cookie', 'x-xss-protection']) {
      assert.ok(!names.includes(banned), `${r.path}: must not set ${banned}`);
    }
    if (r.path !== '/*') {
      // Path rules only set caching, so nothing conflicts with /* (both match the same request).
      assert.deepEqual(names, ['cache-control'], `${r.path}: path rules set Cache-Control only`);
    }
  }
  assert.ok(!all.headers.some((h) => h.name === 'cache-control'), '/* must not set Cache-Control');

  for (const p of ['/sw.js', '/config.js']) {
    const r = rules.find((x) => x.path === p);
    assert.ok(r, `${p} has a rule`);
    assert.match(header(r, 'cache-control')[0], /\bno-cache\b|\bno-store\b/, `${p} is revalidated every load`);
  }

  assert.deepEqual(header(all, 'x-content-type-options'), ['nosniff']);
  assert.deepEqual(header(all, 'referrer-policy'), ['strict-origin-when-cross-origin']);
  const hsts = header(all, 'strict-transport-security')[0];
  assert.ok(hsts, 'HSTS is set');
  assert.ok(Number(hsts.match(/max-age=(\d+)/)?.[1]) >= 31536000, 'HSTS max-age is at least one year');

  const pp = header(all, 'permissions-policy')[0];
  assert.ok(pp, 'Permissions-Policy is set');
  assert.match(pp, /(^|,\s*)camera=\(self\)(,|$)/, 'camera=(self)');
  assert.match(pp, /(^|,\s*)geolocation=\(self\)(,|$)/, 'geolocation=(self)');
  assert.match(pp, /(^|,\s*)microphone=\(\)(,|$)/, 'microphone off');
  assert.ok(!pp.includes('*'), 'no * allowlist in Permissions-Policy');

  const cspValues = header(all, 'content-security-policy');
  assert.equal(cspValues.length, 1, 'exactly one CSP header');
  checkCsp(cspValues[0], origin);
}

function checkCsp(value, origin) {
  assert.ok(!/[\r\n]/.test(value), 'CSP is one line');
  assert.ok(!/'unsafe-|'wasm-unsafe-eval'|'strict-dynamic'/.test(value), "no 'unsafe-*' keywords");
  const csp = parseCsp(value);

  const exact = {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    'style-src': ["'self'"],
    'connect-src': ["'self'", origin],
    'img-src': ["'self'", 'blob:', 'data:', origin],
    'frame-ancestors': ["'none'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
  };
  for (const [name, want] of Object.entries(exact)) {
    assert.deepEqual([...(csp.get(name) ?? [])].sort(), [...want].sort(), `${name} is exactly ${want.join(' ')}`);
  }
  const allowedDirectives = new Set([...Object.keys(exact), 'font-src', 'manifest-src', 'worker-src',
    'media-src', 'frame-src', 'upgrade-insecure-requests']);
  for (const name of csp.keys()) assert.ok(allowedDirectives.has(name), `unexpected CSP directive ${name}`);

  for (const [name, sources] of csp) {
    for (const s of sources) {
      assert.ok(!s.includes('*'), `${name}: no wildcard (${s})`);
      assert.ok(!s.startsWith('http:') && !s.startsWith('ws:') && !s.startsWith('wss:'), `${name}: no http/ws source (${s})`);
      assert.ok(s !== 'https:', `${name}: no scheme-only https:`);
      const schemeOnly = /^[a-z][a-z0-9+.-]*:$/.test(s);
      if (schemeOnly) {
        const ok = (name === 'img-src' && (s === 'data:' || s === 'blob:')) || (name === 'media-src' && s === 'blob:');
        assert.ok(ok, `${name}: scheme-only source ${s} is not allowed here`);
      }
      if (/^https:\/\//.test(s)) {
        assert.equal(s, origin, `${name}: the only host allowed is the Supabase origin`);
        assert.ok(['connect-src', 'img-src'].includes(name), `${name}: no external host`);
      }
    }
  }
}

// Reference rendering, the behaviour scripts/build.mjs must match (see "renderHeaders" below).
function referenceRender(template, supabaseUrl) {
  if (typeof supabaseUrl !== 'string' || !ORIGIN_RE.test(supabaseUrl)) throw new Error('bad SUPABASE_URL');
  return template.split(PLACEHOLDER).join(supabaseUrl);
}

const HOSTILE_URLS = [
  '',
  'https://*.supabase.co',
  'http://abcdefghijklmnopqrst.supabase.co',
  'https://abcdefghijklmnopqrst.supabase.co/',
  'https://abcdefghijklmnopqrst.supabase.co/rest/v1',
  'https://abcdefghijklmnopqrst.supabase.co:443',
  "https://abcdefghijklmnopqrst.supabase.co; script-src 'unsafe-inline' *",
  'https://abcdefghijklmnopqrst.supabase.co\n  Access-Control-Allow-Origin: *',
  'https://abcdefghijklmnopqrst.supabase.co https://evil.example',
  'https://evil.example',
  'https://abcdefghijklmnopqrst.supabase.co.evil.example',
  "'unsafe-inline'",
];

// ---------- tests ----------
describe('scripts/_headers.template', () => {
  test('parses and meets the policy with a sample origin', async () => {
    const tpl = await readFile(TEMPLATE, 'utf8');
    checkRules(parseHeaders(referenceRender(tpl, SAMPLE_ORIGIN)), SAMPLE_ORIGIN);
  });

  test('the placeholder appears only in connect-src and img-src, and no host is hard-coded', async () => {
    const tpl = await readFile(TEMPLATE, 'utf8');
    const live = tpl.split(/\r?\n/).filter((l) => !l.trim().startsWith('#')).join('\n');
    assert.equal(live.split(PLACEHOLDER).length - 1, 2, 'placeholder used exactly twice');
    assert.ok(!/supabase\.co/.test(live), 'no Supabase host is hard-coded in the template');
    assert.ok(!/https?:\/\//.test(live), 'no URL is hard-coded in the template');
    const csp = parseCsp(parseHeaders(live).find((r) => r.path === '/*').headers
      .find((h) => h.name === 'content-security-policy').value);
    for (const [name, sources] of csp) {
      if (sources.includes(PLACEHOLDER)) assert.ok(['connect-src', 'img-src'].includes(name), name);
    }
  });

  test('the reference renderer refuses hostile SUPABASE_URL values', async () => {
    const tpl = await readFile(TEMPLATE, 'utf8');
    for (const bad of HOSTILE_URLS) assert.throws(() => referenceRender(tpl, bad), undefined, JSON.stringify(bad));
  });

  test('the checker itself rejects weakened policies', async () => {
    const tpl = await readFile(TEMPLATE, 'utf8');
    // Mutate only the live lines, so a match inside a comment cannot hide a missed check.
    const good = referenceRender(tpl, SAMPLE_ORIGIN).split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
    checkRules(parseHeaders(good), SAMPLE_ORIGIN);
    const weakened = [
      good.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'"),
      good.replace("script-src 'self'", "script-src 'self' https://cdn.example"),
      good.replace(`connect-src 'self' ${SAMPLE_ORIGIN}`, "connect-src 'self' https://*.supabase.co"),
      good.replace(`connect-src 'self' ${SAMPLE_ORIGIN}`, `connect-src 'self' ${SAMPLE_ORIGIN} wss:`),
      good.replace("frame-ancestors 'none'", "frame-ancestors *"),
      good.replace("object-src 'none'; ", ''),
      good.replace('X-Content-Type-Options: nosniff', 'X-Content-Type-Options: none'),
      good.replace('camera=(self)', 'camera=*'),
      good.replace('/sw.js\n  Cache-Control: no-cache', '/sw.js\n  Cache-Control: max-age=86400'),
      good.replace('/*\n', '/*\n  Access-Control-Allow-Origin: *\n'),
    ];
    weakened.forEach((text, i) => {
      assert.notEqual(text, good, `mutation ${i} applied`);
      assert.throws(() => checkRules(parseHeaders(text), SAMPLE_ORIGIN), undefined, `mutation ${i} caught`);
    });
  });
});

describe('scripts/build.mjs renderHeaders()', () => {
  test('matches the policy and refuses hostile SUPABASE_URL values', async (t) => {
    const src = (await exists(BUILD)) ? await readFile(BUILD, 'utf8') : '';
    if (!/export\s+(async\s+)?function\s+renderHeaders\b|export\s*\{[^}]*\brenderHeaders\b/.test(src)) {
      t.skip('scripts/build.mjs does not export renderHeaders yet (handoff to netlify-engineer)');
      return;
    }
    const { renderHeaders } = await import(pathToFileURL(BUILD).href);
    const tpl = await readFile(TEMPLATE, 'utf8');
    const out = await renderHeaders(tpl, SAMPLE_ORIGIN);
    assert.ok(!out.includes(PLACEHOLDER), 'no placeholder left');
    checkRules(parseHeaders(out), SAMPLE_ORIGIN);
    for (const bad of HOSTILE_URLS) {
      await assert.rejects(async () => renderHeaders(tpl, bad), undefined, JSON.stringify(bad));
    }
  });
});

describe('generated files (after npm run build)', () => {
  test('public/_headers meets the policy', async (t) => {
    if (!(await exists(GENERATED))) { t.skip('public/_headers not generated; run npm run build'); return; }
    const text = await readFile(GENERATED, 'utf8');
    assert.ok(!text.includes(PLACEHOLDER), 'no placeholder left');
    const rules = parseHeaders(text);
    const csp = parseCsp(rules.find((r) => r.path === '/*').headers.find((h) => h.name === 'content-security-policy').value);
    const origin = csp.get('connect-src').find((s) => s !== "'self'");
    assert.match(origin ?? '', ORIGIN_RE, 'connect-src names one exact Supabase origin');
    checkRules(rules, origin);
  });

  test('public/config.js holds only the URL, a publishable key and the build id', async (t) => {
    if (!(await exists(CONFIG))) { t.skip('public/config.js not generated; run npm run build'); return; }
    const text = await readFile(CONFIG, 'utf8');
    assert.ok(!/sb_secret_/.test(text), 'no Supabase secret key');
    assert.ok(!/eyJ[A-Za-z0-9_-]{10,}\./.test(text), 'no legacy JWT key (anon or service_role)');
    assert.ok(!/sk-ant-|github_pat_|ghp_/.test(text), 'no Anthropic or GitHub token');
    const exportsFound = [...text.matchAll(/export\s+const\s+([A-Z_]+)/g)].map((m) => m[1]).sort();
    assert.deepEqual(exportsFound, ['BUILD_ID', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_URL']);
    const cfg = await import(pathToFileURL(CONFIG).href);
    assert.match(cfg.SUPABASE_URL, ORIGIN_RE);
    assert.match(cfg.SUPABASE_PUBLISHABLE_KEY, /^sb_publishable_[A-Za-z0-9_-]+$/);
  });
});
