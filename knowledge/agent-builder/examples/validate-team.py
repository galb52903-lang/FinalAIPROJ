"""Worked example: validate the whole Circlo team before committing a change to it.

Run from the repo root: python3 knowledge/agent-builder/examples/validate-team.py
Checks (code.claude.com sub-agents and skills docs, 2026-12-14):
  * every agent file has YAML frontmatter with `name` and `description` (required); no ':' in name
  * `model`, if present, is sonnet | opus | haiku | fable | inherit | a full claude-* model ID
  * every skill an agent lists in `skills:` exists as .claude/skills/<name>/SKILL.md
  * no preloaded skill sets disable-model-invocation: true (that blocks preloading into subagents)
  * every skill is used by at least one agent, and every agent has a knowledge/<name>/ folder
  * after step 8: every agent body contains a "Before you answer" section
"""
import pathlib
import re
import sys

import yaml

root = pathlib.Path(".")
errors = []


def frontmatter(path):
    text = path.read_text()
    m = re.match(r"^---\n(.*?)\n---\n(.*)$", text, re.S)
    if not m:
        errors.append(f"{path}: no frontmatter")
        return {}, ""
    return yaml.safe_load(m.group(1)) or {}, m.group(2)


skills = {}
for p in sorted(root.glob(".claude/skills/*/SKILL.md")):
    fm, _ = frontmatter(p)
    skills[p.parent.name] = fm
    if not fm.get("description"):
        errors.append(f"{p}: missing description")

used = set()
for p in sorted(root.glob(".claude/agents/*.md")):
    fm, body = frontmatter(p)
    name = fm.get("name", "")
    if not name or ":" in name:
        errors.append(f"{p}: bad or missing name")
    if not fm.get("description"):
        errors.append(f"{p}: missing description")
    model = fm.get("model")
    if model and model not in {"sonnet", "opus", "haiku", "fable", "inherit"} and not str(model).startswith("claude-"):
        errors.append(f"{p}: unknown model {model}")
    for s in fm.get("skills") or []:
        used.add(s)
        if s not in skills:
            errors.append(f"{p}: skill '{s}' does not exist")
        elif skills[s].get("disable-model-invocation") is True:
            errors.append(f"{p}: skill '{s}' has disable-model-invocation and cannot be preloaded")
    if not (root / "knowledge" / name).is_dir():
        errors.append(f"{p}: no knowledge/{name}/ folder")
    if "--require-before-you-answer" in sys.argv and "## Before you answer" not in body:
        errors.append(f"{p}: missing 'Before you answer' section")

for s in sorted(set(skills) - used):
    errors.append(f".claude/skills/{s}: not used by any agent")

agents = len(list(root.glob(".claude/agents/*.md")))
if errors:
    print("\n".join(errors))
    sys.exit(1)
print(f"OK: {agents} agents, {len(skills)} skills, all wired, all with knowledge folders")
