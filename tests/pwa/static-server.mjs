// Tiny static server for public/ that behaves like Netlify's "/* -> /index.html (200)" rewrite:
// real files win, unknown paths get index.html. If the generated public/config.js is missing, a
// harmless stub is always served instead, so the app boots (test values only, never a real key).
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml',
};
const stubConfig = (build) => `export const SUPABASE_URL = "https://stub-project.supabase.co";\nexport const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_stub";\nexport const BUILD_ID = ${JSON.stringify(build)};\n`;

export async function startStaticServer({ build = 'test-1' } = {}) {
  let currentBuild = build;
  const hits = [];
  const server = http.createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    hits.push(path);
    const send = (status, type, body) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-cache' }); res.end(body); };
    if (path === '/config.js') return send(200, TYPES['.js'], stubConfig(currentBuild)); // always the stub: tests never use a real generated config
    const file = normalize(join(ROOT, path === '/' ? 'index.html' : path));
    if (!file.startsWith(ROOT)) return send(403, 'text/plain', 'no');
    try {
      if ((await stat(file)).isFile()) return send(200, TYPES[extname(file)] ?? 'application/octet-stream', await readFile(file));
    } catch { /* not a file */ }
    if (path === '/config.js') return send(200, TYPES['.js'], stubConfig(currentBuild));
    if (path.startsWith('/api/')) return send(404, 'application/json', '{"error":"not_found"}');
    return send(200, TYPES['.html'], await readFile(join(ROOT, 'index.html')));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { base: `http://localhost:${server.address().port}`, hits, setBuild: (b) => { currentBuild = b; }, close: () => new Promise((r) => server.close(r)) };
}
