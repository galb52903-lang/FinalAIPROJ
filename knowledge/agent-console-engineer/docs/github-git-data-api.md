# GitHub REST for one atomic commit

> Sources: https://docs.github.com/en/rest/git/refs · …/git/commits · …/git/trees · …/git/blobs · https://docs.github.com/en/rest/repos/contents · https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens · https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api · Retrieved 2026-12-14

## Why the Git Data API, not the Contents API

- **The Contents API (`PUT /repos/{o}/{r}/contents/{path}`) makes one commit per file.**
- **An approved proposal must land as one commit,** so it can be reviewed and reverted as a unit. Use the Git Data API instead:

```
1. GET   /repos/{o}/{r}/git/ref/heads/main                -> object.sha (HEAD)
2. GET   /repos/{o}/{r}/git/commits/{HEAD}                -> tree.sha (base tree)
3. POST  /repos/{o}/{r}/git/blobs   {content, encoding:"utf-8"}   (one per file) -> blob sha
4. POST  /repos/{o}/{r}/git/trees   {base_tree, tree:[{path, mode:"100644", type:"blob", sha}]}
5. POST  /repos/{o}/{r}/git/commits {message, tree, parents:[HEAD]}
6. PATCH /repos/{o}/{r}/git/refs/heads/main {sha:newCommit, force:false}
```

- **Step 6 without `force` fails with 422** if `main` moved since step 1 (not a fast-forward). Tell the admin "main changed, re-run the proposal". Never force.
- **Deleting a file:** a tree entry with `sha: null`. Circlo does not allow deletes in v1.

## Token

- **Use a fine-grained personal access token:**
  - **Repository access: only `galb52903-lang/FinalAIPROJ`.**
  - Permissions: **Contents: Read and write**. Metadata: Read is added automatically. Nothing else.
  - Set an expiration date and rotate it.
- **Store it as `GITHUB_TOKEN` in Netlify** (Functions scope, marked secret). Never in code, prompts or the browser.
- **Send it as `Authorization: Bearer <token>`,** with `Accept: application/vnd.github+json` and `X-GitHub-Api-Version: 2022-11-28`.

## Rate limits

- **An authenticated token gets 5,000 requests per hour.** One approval with n files uses about 5 + n calls.
- **The secondary limits** apply to bursts and to too many content-creating requests. Do not parallelize the blob uploads aggressively.
- **Read `x-ratelimit-remaining` and `retry-after`.**
