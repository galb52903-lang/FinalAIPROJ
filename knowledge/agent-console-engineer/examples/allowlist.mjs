// Path allow-list for agent proposals (decision 0007, amended by 0011: public/sw.js is denied too).
// Checked again at Approve time.
const ALLOW = [/^public\/(?!(?:_headers|sw\.js)$).+/, /^docs\/.+/, /^knowledge\/.+/, /^data\/[^/]+\.json$/, /^tests\/.+/];
export const MAX_FILES = 10;
export const MAX_BYTES = 200 * 1024;

// Returns the list of problems; empty means the proposal may be committed.
export function checkPaths(files) {
  const problems = [];
  if (files.length > MAX_FILES) problems.push(`too many files (${files.length} > ${MAX_FILES})`);
  const bytes = files.reduce((n, f) => n + Buffer.byteLength(f.content ?? ''), 0);
  if (bytes > MAX_BYTES) problems.push(`too large (${bytes} bytes)`);
  for (const { path } of files) {
    const bad = typeof path !== 'string' || path.startsWith('/') || path.includes('\\') ||
      path.split('/').some((p) => p === '..' || p === '.' || p === '') || !ALLOW.some((re) => re.test(path));
    if (bad) problems.push(String(path));
  }
  return problems;
}
