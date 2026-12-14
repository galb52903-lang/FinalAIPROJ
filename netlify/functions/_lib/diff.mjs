// Unified diff for the Approve screen, computed by the server from (current file on main, proposed file).
// The model never writes the diff, so what the admin reads is derived from exactly what will be committed.
// Line LCS; for very large pairs it falls back to "remove all, add all", which is still exact.
const CONTEXT = 3;
const MAX_CELLS = 4_000_000;

const splitLines = (text) => {
  if (text === null || text === undefined || text === '') return [];
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
};

// Edit script: [{ op: ' ' | '-' | '+', line }]
function editScript(a, b) {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA -= 1; endB -= 1; }
  const head = a.slice(0, start).map((line) => ({ op: ' ', line }));
  const tail = a.slice(endA).map((line) => ({ op: ' ', line }));
  const A = a.slice(start, endA);
  const B = b.slice(start, endB);
  const n = A.length;
  const m = B.length;
  const mid = [];
  if ((n + 1) * (m + 1) > MAX_CELLS) {
    for (const line of A) mid.push({ op: '-', line });
    for (const line of B) mid.push({ op: '+', line });
  } else {
    const w = m + 1;
    const L = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        L[i * w + j] = A[i] === B[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { mid.push({ op: ' ', line: A[i] }); i += 1; j += 1; }
      else if (L[(i + 1) * w + j] >= L[i * w + j + 1]) { mid.push({ op: '-', line: A[i] }); i += 1; }
      else { mid.push({ op: '+', line: B[j] }); j += 1; }
    }
    while (i < n) mid.push({ op: '-', line: A[i++] });
    while (j < m) mid.push({ op: '+', line: B[j++] });
  }
  return [...head, ...mid, ...tail];
}

/** The diff body for a proposal: one section per file, in order. Shared by propose and approve so the
 *  approve check can rebuild it byte for byte. olds[i] is the file on main (null = new file). */
export function diffBody(files, olds) {
  return files.map((f, i) => unifiedDiff(f.path, olds[i], f.content) || `(no change in ${f.path})\n`).join('\n');
}

/** Stored diff = "Summary: <one line>\n\n" + body. Returns the body. */
export function stripSummary(diff) {
  const s = String(diff ?? '');
  return s.startsWith('Summary: ') ? s.slice(s.indexOf('\n') + 1).replace(/^\n/, '') : s;
}

/** unifiedDiff(path, oldText | null, newText) -> string ('' when identical). null oldText = new file. */
export function unifiedDiff(path, oldText, newText) {
  if (oldText === newText) return '';
  const a = splitLines(oldText);
  const b = splitLines(newText);
  const script = editScript(a, b);
  const out = [`--- ${oldText === null ? '/dev/null' : `a/${path}`}`, `+++ b/${path}`];
  // Group changes into hunks with CONTEXT lines around them.
  let k = 0;
  const lineA = []; // 1-based positions before each script entry
  const lineB = [];
  let pa = 1;
  let pb = 1;
  for (const e of script) { lineA.push(pa); lineB.push(pb); if (e.op !== '+') pa += 1; if (e.op !== '-') pb += 1; }
  while (k < script.length) {
    while (k < script.length && script[k].op === ' ') k += 1;
    if (k >= script.length) break;
    const from = Math.max(0, k - CONTEXT);
    let to = k;
    let lastChange = k;
    while (to < script.length && to - lastChange <= CONTEXT * 2) {
      if (script[to].op !== ' ') lastChange = to;
      to += 1;
    }
    const end = Math.min(script.length, lastChange + CONTEXT + 1);
    const hunk = script.slice(from, end);
    const countA = hunk.filter((e) => e.op !== '+').length;
    const countB = hunk.filter((e) => e.op !== '-').length;
    const startA = countA ? lineA[from] : lineA[from] - 1;
    const startB = countB ? lineB[from] : lineB[from] - 1;
    out.push(`@@ -${startA},${countA} +${startB},${countB} @@`);
    for (const e of hunk) out.push(e.op + e.line);
    k = end;
  }
  return out.join('\n') + '\n';
}
