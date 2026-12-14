# Claude Code skills (`.claude/skills/<name>/SKILL.md`)

> Source: https://code.claude.com/docs/en/skills · Retrieved 2026-12-14

## Layout

- **One folder per skill, with `SKILL.md` inside.** The folder name becomes the `/name` command.
- **Supporting files** (scripts, references) sit next to `SKILL.md` and are linked from it.
- **Keep `SKILL.md` under 500 lines.** Move detailed reference material into separate files.
- **The older `.claude/commands/*.md` format still works.**

## Frontmatter

| Field | Notes |
| --- | --- |
| `name` | Optional. Defaults to the folder name. |
| `description` | Recommended. Claude uses it to decide when to apply the skill. **Put the key use case first.** With `when_to_use`, it is capped at **1,536 characters** in the skill listing. |
| `when_to_use` | Extra trigger phrases, appended to the description |
| `disable-model-invocation: true` | Manual `/name` only. **This also stops the skill from being preloaded into subagents.** Never set it on a Circlo skill that agents list in `skills:`. |
| `user-invocable: false` | Hides the skill from the `/` menu; for background knowledge |
| `allowed-tools` | Tools pre-approved while the skill runs |
| `model`, `context: fork`, `agent` | Run the skill on another model, or in a forked subagent |

## Circlo conventions

- **Quote every description in YAML.** Descriptions with `: ` broke the frontmatter in step 7.
- **Each skill has a "Rules" section with the source and retrieval date,** and a checklist that experts can verify.
- **Skills are shared rules. Knowledge folders hold per-agent reference material and examples.** When a skill and a knowledge note disagree, fix both through `agent-builder` (CLAUDE.md rule).
