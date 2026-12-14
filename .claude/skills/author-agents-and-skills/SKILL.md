---
name: author-agents-and-skills
description: "Write and fix Claude Code subagents (.claude/agents/*.md) and skills (.claude/skills/<name>/SKILL.md) for Circlo. Use when adding, changing or repairing an agent, skill or knowledge folder."
---

# Author agents and skills

## Subagent files (.claude/agents/<name>.md)

From https://code.claude.com/docs/en/sub-agents:

- YAML frontmatter, then the system prompt in Markdown.
- `name` (required): lowercase with hyphens. No `:`.
- `description` (required): when Claude should delegate to this agent.
- `tools` (optional): omit to inherit every tool. List tools only to restrict.
- `model` (optional): `sonnet`, `opus`, `haiku`, `fable`, a full model ID, or `inherit`.
- `skills` (optional): skills preloaded into the agent at startup. The **full skill content** is injected, not only its description.
- Others: `disallowedTools`, `effort`, `maxTurns`, `memory`, `color`, `isolation`, `background`.
- Agents created during a session may only load in the next session.

## Skill files (.claude/skills/<name>/SKILL.md)

From https://code.claude.com/docs/en/skills:

- Frontmatter: `name` (defaults to the folder name) and `description`. The description is recommended: put the key use case first, because `description` plus `when_to_use` is truncated at 1,536 characters in the listing.
- Optional: `when_to_use`, `allowed-tools`, `user-invocable`, `disable-model-invocation`, `paths`, `context: fork`, `agent`.
- **Do not set `disable-model-invocation: true` on a skill an agent preloads.** It prevents preloading into subagents.
- Supporting files can sit next to SKILL.md and be linked from it.

## Circlo conventions

- Every agent body has these sections:
  - Role
  - Responsibilities
  - Read first
  - Working rules
  - Output format (ending with **Handoffs** and **Decisions for the user**)
  - Done when
- Every skill lists its owners in docs/expert-roster.md. Update the roster when skills change.
- Knowledge lives in knowledge/<agent-name>/docs and /examples. Agents read it before answering.
