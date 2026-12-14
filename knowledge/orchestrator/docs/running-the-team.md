# Running the Circlo team

> Sources: https://code.claude.com/docs/en/sub-agents (nesting, background, fresh context) · Circlo CLAUDE.md and docs/expert-roster.md · Retrieved 2026-12-14

## What the platform gives you

- **You can launch experts as subagents,** up to three layers below the main conversation.
  - **Launch all ready experts in one message,** so they run in parallel.
  - **Wait only for real dependencies.**
- **Each expert starts with a fresh context.** It sees its own file, its preloaded skills, CLAUDE.md, and *your brief*, nothing else from this conversation.
- **An expert's report is not shown to the user.** You must relay what matters.
- **Experts never call each other.** They list **Handoffs**; you route them.

## Brief template (copy for every launch)

```
Goal: <one sentence>
Read first: <docs/NN files>, <decisions>, your knowledge folder
Inputs: <exact files or outputs from earlier waves, with paths>
Constraints: <decisions, limits, security rules that apply>
Return: Summary, Files, Handoffs, Decisions for the user
Done when: <testable criteria>
```

## Peer review routing (always)

| Change | Reviewers |
| --- | --- |
| Netlify Function, RLS policy, header, token, approve flow | security-engineer |
| Any screen | Sable (visual) and Wren (flow and copy) |
| Any feature | qa-engineer (release gate) |
| Agents, skills, knowledge | agent-builder |
| Listing rules, hazard prompt | trust-safety-expert |

## Decisions and deploys

- **Collect every "Decision for the user" from a wave** and ask them **together**, with a recommendation each.
- **Decisions `docs/decisions/0001–0013` are accepted; `0014` is proposed (step 11).** Experts propose changes; they do not reverse decisions.

## When no Agent tool is available (step 11 lesson)

- **A subagent at the nesting limit cannot launch experts.**
- **Do each expert's part yourself, in wave order,** using that expert's knowledge folder and skills.
- **Label the work per expert** in the report, and still run every peer-review checklist.
- **Say plainly in the report that the experts did not run as separate agents.**
- **Batch production deploys.** Each costs 15 Netlify credits, and about 13 deploys a month fit the Free plan (netlify-engineer budget). Deploy only after the release gate passes.
