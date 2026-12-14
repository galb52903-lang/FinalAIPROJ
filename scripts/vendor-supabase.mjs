// Builds public/vendor/supabase-js.mjs: one pinned, minified ESM file of @supabase/supabase-js for the
// browser, so the CSP can stay script-src 'self' (docs/architecture-plan.md section 1).
// Usage: node scripts/vendor-supabase.mjs [--from <dir containing node_modules>]
// Needs @supabase/supabase-js and esbuild installed (devDependencies in package.json).
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fromIdx = process.argv.indexOf('--from');
const base = fromIdx > -1 ? path.resolve(process.argv[fromIdx + 1]) : root;
const require = createRequire(path.join(base, 'package.json'));

const esbuild = require('esbuild');
const pkgPath = require.resolve('@supabase/supabase-js/package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
const entry = path.join(path.dirname(pkgPath), 'dist', 'index.mjs');

const out = path.join(root, 'public', 'vendor');
mkdirSync(out, { recursive: true });
const outfile = path.join(out, 'supabase-js.mjs');

await esbuild.build({
  entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'browser',
  target: 'es2020', minify: true, legalComments: 'inline', logLevel: 'warning',
});

const sha256 = createHash('sha256').update(readFileSync(outfile)).digest('hex');
writeFileSync(path.join(out, 'README.md'), `# public/vendor

\`supabase-js.mjs\` is a single ESM bundle of \`@supabase/supabase-js\` **${pkg.version}**, built by
\`node scripts/vendor-supabase.mjs\` (esbuild ${esbuild.version}, minified, target es2020). It is committed so the app needs no CDN and the
Content Security Policy can stay \`script-src 'self'\`.

- Package: https://www.npmjs.com/package/@supabase/supabase-js/v/${pkg.version}
- sha256 of \`supabase-js.mjs\`: \`${sha256}\`

To upgrade: change the pinned version in \`package.json\`, run \`npm install\`, run the script, review the diff, and
commit both files. Do not edit the bundle by hand. Agents cannot edit \`scripts/**\` (decision 0007).
`);
console.log(`supabase-js ${pkg.version} -> ${path.relative(root, outfile)} sha256 ${sha256}`);
