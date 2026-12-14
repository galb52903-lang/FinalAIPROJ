# agent-console-engineer knowledge

Read everything here before answering. Prefer it over memory.

| File | Read when |
| --- | --- |
| `docs/claude-streaming-and-tools.md` | Chat streaming, the `propose_changes` tool, model choice |
| `docs/github-git-data-api.md` | The Approve flow, the token, rate limits |
| `examples/atomic-commit.mjs` | ref → commit → blobs → tree → commit → PATCH ref (no force) |
| `examples/allowlist.mjs` | Decisions 0007 and 0011 paths, at most 10 files, 200 KB, no `..`, `public/_headers` and `public/sw.js` blocked |
| `examples/sse.mjs` | Re-streaming Claude text deltas as SSE |
| `examples/agent-console.test.mjs` | Tests against a fake GitHub, including the 422 non-fast-forward case |

## Run

```bash
node --test knowledge/agent-console-engineer/examples/*.test.mjs
```

**Last run, 2026-12-14:** all tests pass. GitHub and Claude are faked, and no token is used.
