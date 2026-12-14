// Worked example: commit an approved proposal to GitHub as ONE atomic commit (Git Data API).
// Endpoints (docs.github.com, 2026-12-14), all need fine-grained "Contents: write":
//   GET   /repos/{o}/{r}/git/ref/heads/main
//   GET   /repos/{o}/{r}/git/commits/{sha}
//   POST  /repos/{o}/{r}/git/blobs    {content, encoding: "utf-8"|"base64"}
//   POST  /repos/{o}/{r}/git/trees    {base_tree, tree:[{path, mode:"100644", type:"blob", sha}]}
//   POST  /repos/{o}/{r}/git/commits  {message, tree, parents:[head]}
//   PATCH /repos/{o}/{r}/git/refs/heads/main  {sha}   <- no `force`: fast-forward only

import { checkPaths } from './allowlist.mjs';

export async function commitProposal({ repo, token, files, message, fetchImpl = fetch }) {
  const bad = checkPaths(files);
  if (bad.length) throw new Error(`rejected paths: ${bad.join(', ')}`);

  const gh = async (method, path, body) => {
    const res = await fetchImpl(`https://api.github.com/repos/${repo}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const err = new Error(`GitHub ${method} ${path} -> ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  };

  const ref = await gh('GET', '/git/ref/heads/main');
  const head = ref.object.sha;
  const headCommit = await gh('GET', `/git/commits/${head}`);
  const blobs = [];
  for (const f of files) {
    blobs.push(await gh('POST', '/git/blobs', { content: f.content, encoding: 'utf-8' }));
  }
  const tree = await gh('POST', '/git/trees', {
    base_tree: headCommit.tree.sha,
    tree: files.map((f, i) => ({ path: f.path, mode: '100644', type: 'blob', sha: blobs[i].sha })),
  });
  const commit = await gh('POST', '/git/commits', { message, tree: tree.sha, parents: [head] });
  try {
    await gh('PATCH', '/git/refs/heads/main', { sha: commit.sha }); // never force
  } catch (e) {
    // main moved since we read it: do not overwrite, ask the user to regenerate.
    if (e.status === 422) return { status: 'stale', commit: null };
    throw e;
  }
  return { status: 'committed', commit: commit.sha };
}
