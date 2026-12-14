---
name: github-atomic-commits
description: "Commit an approved agent proposal to GitHub as one atomic commit with a fine-grained token. Use for the Agent Console approve flow."
---

# Github atomic commits

## Flow (docs.github.com, read 2026-12-14)

1. `GET /repos/{owner}/{repo}/git/ref/heads/main` gives the head commit SHA. Then `GET` the commit to get its tree SHA.
2. `POST /repos/{owner}/{repo}/git/blobs` for each file (`content`, `encoding: "utf-8"` or `"base64"`).
3. `POST /repos/{owner}/{repo}/git/trees` with `base_tree` set to the head tree and one entry per file (`path`, `mode: "100644"`, `type: "blob"`, `sha`).
4. `POST /repos/{owner}/{repo}/git/commits` with `message`, `tree` and `parents: [head]`. The message names the agent, the proposal ID and the approving user.
5. `PATCH /repos/{owner}/{repo}/git/refs/heads/main` with `{sha}` and **no `force`**, so the update is fast-forward only. If `main` moved, it fails with an error; mark the proposal `stale` and ask the user to regenerate.

## Token

- Fine-grained personal access token, with Repository access set to **Only select repositories** (this repo).
- Permission: **Contents: Read and write**. Metadata read is automatic.
- Set an expiry. GitHub removes tokens unused for a year.
- The rate limit is 5,000 requests an hour.

## Before committing, always

- Re-check every path against the allow-list in docs/decisions/0007:
  - allowed: public/** except public/_headers and public/sw.js (decision 0011), docs/**, knowledge/**, data/*.json, tests/**,
  - rejected: `..`, absolute paths, symlinks.
- Allow at most 10 files and 200 KB in total.
- Make it idempotent: an already-approved proposal returns its existing commit SHA.

## Tests

Mock the GitHub API. Assert the call order, the absence of force, and that paths outside the allow-list are rejected.
