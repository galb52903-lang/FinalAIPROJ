# Worked example: adding the `supabase-auth-engineer` agent (step 11)

This is what "good" looks like when the team grows. Every step is required.

## 1. Agent file: `.claude/agents/supabase-auth-engineer.md`

```markdown
---
name: supabase-auth-engineer
description: "Builds Circlo's Supabase Auth: email and password sign-up and login, Continue with Google, password reset, the profiles role, and token checks in functions. Use for any login, session or role change."
model: sonnet
skills:
  - function-auth-guard
  - supabase-rls-and-storage
  - supabase-auth            # new skill, created in step 2
---

# supabase-auth-engineer

## Role
...same sections as every Circlo agent: Role, Responsibilities, Read first,
Working rules, Output format (Handoffs, Decisions for the user), Done when,
Before you answer...
```

Rules from the Claude Code docs:

- `name` and `description` are required.
- `skills:` injects each skill's **full content** at startup.
- Omit `tools` to inherit every tool.

## 2. Skill file: `.claude/skills/supabase-auth/SKILL.md`

- Frontmatter with `name` and a `description` that puts the key use case first. Its text is truncated at 1,536 characters in the skill listing.
- **Do not** set `disable-model-invocation: true`, because that stops the skill from being preloaded into subagents.

## 3. Knowledge: `knowledge/supabase-auth-engineer/`

```
README.md                 what to read when
docs/auth-passwords.md    > Source: https://supabase.com/docs/guides/auth/passwords · Retrieved YYYY-MM-DD
docs/google-login.md      > Source: https://supabase.com/docs/guides/auth/social-login/auth-google · Retrieved ...
examples/signin.mjs       small, runnable, tested
```

## 4. Bookkeeping

- Add a row to `docs/expert-roster.md` (agents table and skills table) and to the skill matrix.
- Add a row to `docs/agent-brains.md` (name, model, why, personality, knowledge folder).
- Run `python3 knowledge/agent-builder/examples/validate-team.py`. It must print `OK`.
- Start a new Claude Code session before using the agent, because new agents may only load in the next session.
