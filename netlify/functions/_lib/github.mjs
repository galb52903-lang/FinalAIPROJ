// GitHub REST for the Agent Console (knowledge/agent-console-engineer/docs/github-git-data-api.md,
// docs.github.com read 2026-12-14). Fine-grained token, this repository only, Contents: read and write.
// GITHUB_TOKEN and GITHUB_REPO come from process.env in the function; never logged, never returned.
import { checkFiles } from './allowlist.mjs';

const REPO_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const SHA_RE = /^[0-9a-f]{40}$/;
export const MAX_READ_BYTES = 60 * 1024;

export class GitHubError extends Error {
  constructor(message, status) { super(message); this.name = 'GitHubError'; this.status = status; }
}

/** githubConfig(process.env) -> { repo, token } | null when not configured or GITHUB_REPO is malformed. */
export function githubConfig(env) {
  const repo = (env.GITHUB_REPO || '').trim();
  const token = env.GITHUB_TOKEN || '';
  if (!token || !REPO_RE.test(repo)) return null;
  return { repo, token };
}

const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');

export function makeGitHub({ repo, token, fetchImpl = fetch }) {
  async function gh(method, path, body, { allow404 = false } = {}) {
    const res = await fetchImpl(`https://api.github.com/repos/${repo}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'circlo-agent-console',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (allow404 && res.status === 404) return null;
    if (!res.ok) throw new GitHubError(`GitHub ${method} ${path.split('?')[0]} -> ${res.status}`, res.status);
    return res.json();
  }

  async function head() {
    const ref = await gh('GET', '/git/ref/heads/main');
    const sha = ref?.object?.sha;
    if (!SHA_RE.test(sha ?? '')) throw new GitHubError('unexpected ref response', 502);
    const commit = await gh('GET', `/git/commits/${sha}`);
    if (!SHA_RE.test(commit?.tree?.sha ?? '')) throw new GitHubError('unexpected commit response', 502);
    return { commit: sha, tree: commit.tree.sha };
  }

  /** Blob SHA of a file at a commit, or null if it does not exist there. */
  async function blobSha(path, ref) {
    const r = await gh('GET', `/contents/${encodePath(path)}?ref=${ref}`, undefined, { allow404: true });
    if (r === null) return null;
    if (Array.isArray(r) || r.type !== 'file') throw new GitHubError(`${path} is not a file`, 409);
    return r.sha;
  }

  /** { exists, sha, content, truncated, binary } for a file at a commit. */
  async function readFile(path, ref) {
    const r = await gh('GET', `/contents/${encodePath(path)}?ref=${ref}`, undefined, { allow404: true });
    if (r === null) return { exists: false, sha: null, content: null };
    if (Array.isArray(r) || r.type !== 'file') return { exists: false, sha: null, content: null, notFile: true };
    if (r.encoding !== 'base64') return { exists: true, sha: r.sha, content: null, tooLarge: true };
    const buf = Buffer.from(r.content || '', 'base64');
    if (buf.includes(0)) return { exists: true, sha: r.sha, content: null, binary: true };
    const text = buf.toString('utf8');
    return { exists: true, sha: r.sha, content: text, truncated: buf.length > MAX_READ_BYTES };
  }

  /** UTF-8 text of a blob by SHA (Git Data API). */
  async function blobText(sha) {
    if (!SHA_RE.test(sha ?? '')) throw new GitHubError('bad blob sha', 400);
    const r = await gh('GET', `/git/blobs/${sha}`);
    return Buffer.from(r.content || '', r.encoding === 'base64' ? 'base64' : 'utf8').toString('utf8');
  }

  /** Paths of every blob in the tree (may be truncated by GitHub for very large repositories). */
  async function listPaths(tree) {
    const r = await gh('GET', `/git/trees/${tree}?recursive=1`);
    return (r.tree || []).filter((e) => e.type === 'blob').map((e) => e.path);
  }

  /**
   * ONE atomic commit on main (Git Data API), fast-forward only, never `force`.
   * Each file carries base_sha: the blob it replaces when the proposal was made (null = new file).
   * If any file changed on main since then, or main moves during the commit, returns { status: 'stale' }.
   */
  async function commitFiles({ files, message }) {
    const problems = checkFiles(files);
    if (problems.length) throw new GitHubError(`rejected: ${problems.join('; ')}`, 400);
    const h = await head();
    for (const f of files) {
      const now = await blobSha(f.path, h.commit);
      if ((f.base_sha ?? null) !== now) return { status: 'stale', commit: null, path: f.path };
    }
    const blobs = [];
    for (const f of files) { // sequential: GitHub's secondary limits dislike bursts of content creation
      blobs.push(await gh('POST', '/git/blobs', { content: f.content, encoding: 'utf-8' }));
    }
    const tree = await gh('POST', '/git/trees', {
      base_tree: h.tree,
      tree: files.map((f, i) => ({ path: f.path, mode: '100644', type: 'blob', sha: blobs[i].sha })),
    });
    const commit = await gh('POST', '/git/commits', { message, tree: tree.sha, parents: [h.commit] });
    if (!SHA_RE.test(commit?.sha ?? '')) throw new GitHubError('unexpected commit response', 502);
    try {
      await gh('PATCH', '/git/refs/heads/main', { sha: commit.sha }); // no `force`: fast-forward only
    } catch (e) {
      if (e.status === 422 || e.status === 409) return { status: 'stale', commit: null };
      throw e;
    }
    return { status: 'committed', commit: commit.sha };
  }

  return { head, blobSha, blobText, readFile, listPaths, commitFiles };
}
