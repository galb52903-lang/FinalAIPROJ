# agent-builder knowledge

Read everything here before answering. Prefer it over memory.

| File | Read when |
| --- | --- |
| `docs/claude-code-subagents.md` | Creating or fixing an agent file: frontmatter, scopes, nesting |
| `docs/claude-code-skills.md` | Creating or fixing a skill |
| `examples/new-agent-walkthrough.md` | The full checklist for adding an agent (step 11 is an example) |
| `examples/validate-team.py` | Checks frontmatter, skill wiring, knowledge folders and "Before you answer" sections |

## Run

```bash
python3 knowledge/agent-builder/examples/validate-team.py --require-before-you-answer
```

**Last run, 2026-12-14:** `OK: 15 agents, 17 skills, all wired, all with knowledge folders`.

**Knowledge folder standard** (every agent): `README.md` (what to read when, how to run), `docs/` (notes from official docs, each starting with `> Source: <url> · Retrieved <date>`), and `examples/` (2–3 small, correct, and where possible runnable, examples with their last run recorded).
