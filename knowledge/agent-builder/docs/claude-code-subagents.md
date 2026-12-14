# Claude Code sub-agents (`.claude/agents/*.md`)

> Source: https://code.claude.com/docs/en/sub-agents · Retrieved 2026-12-14

## Where agent files live (higher priority wins on a name clash)

- **`.claude/agents/`** is project scope. Check it in. Circlo's 15 agents live here.
- **`~/.claude/agents/`** is personal scope, for all your projects.
- **Project agents are discovered by walking up from the working directory** to the repository root.
- **If a new agent is not found, restart Claude Code.** Circlo's rule: start a new session after adding agents.

## Frontmatter

| Field | Required | Notes |
| --- | --- | --- |
| `name` | **yes** | Unique, at most 256 characters. The filename need not match. Hooks see it as `agent_type`. |
| `description` | **yes** | *When Claude should delegate to this agent.* Write the trigger first. |
| `tools` | no | Comma string or YAML list. **Omit it to inherit every tool** available to subagents. |
| `disallowedTools` | no | Removes tools. A specifier such as `Bash(git push *)` still removes the whole tool. |
| `model` | no | `sonnet`, `opus`, `haiku`, `fable`, a full ID (`claude-opus-5-5`), or `inherit` |
| `skills` | no | **Preloads the full skill content** at startup, not just the description. Unlisted skills can still be invoked. |
| `effort` | no | `low` … `max`. Overrides the session effort. |
| `maxTurns`, `permissionMode`, `mcpServers`, `hooks`, `memory`, `background`, `isolation` (`worktree`), `color`, `initialPrompt` | no | See the doc. Circlo uses none of these yet. |

## Nesting and parallel work

- **A subagent can spawn its own subagents, up to three layers below the main conversation.** At the limit the `Agent` tool is withheld, and the subagent does the work itself.
- **This is what lets the `orchestrator` launch experts directly.**
- **Custom subagents spawned from the main conversation start in the background by default.** In an interactive session, a subagent that launches background subagents waits for their results before it finishes.
- **Each subagent starts with a fresh context.** It knows only its system prompt (the file body), its preloaded skills, CLAUDE.md, and the brief it is given. That is why briefs must list inputs, files and done-criteria.

## Circlo conventions

- **Every agent has these body sections:** Role, Responsibilities, Read first, Working rules, Before you answer, Output format (Summary, Files, Handoffs, Decisions for the user), Done when.
- **`skills:` must match `docs/expert-roster.md`.** `examples/validate-team.py` checks this.
