---
name: orchestrate-waves
description: "Plan Circlo work in waves, run ready experts in parallel, route handoffs and run peer reviews. Use when coordinating more than one expert agent."
---

# Orchestrate waves

## Steps

1. Restate the goal and list the deliverables.
2. Map dependencies. For each deliverable, note which expert owns it and which outputs it needs first.
3. Plan **waves**. A wave is every expert whose inputs are ready. Launch them all **at the same time** in one message (several Agent calls together). Wait only when one expert truly needs another's output.
4. Give each expert a complete brief. Experts do not see this conversation, so include:
   - the goal,
   - the files to read (docs/, docs/decisions/, its knowledge folder),
   - exact inputs from earlier waves (paste them or name the files),
   - what to return,
   - what "done" means.
5. Collect the outputs. Pass each one, unchanged or summarized, to the experts that need it next.
6. **Peer review.** Before accepting work, send it to at least one other expert with the relevant skill (see docs/expert-roster.md). Run the reviews in parallel. Send fixes back to the author.
7. Keep a running log: wave, expert, task, result, handoff.

## Report at the end

- Which expert did what.
- Which experts ran in parallel, in which wave.
- Every handoff (from, to, what).
- Decisions still needed from the user, one line each.

## Rules

- All handoffs go through the orchestrator. Experts never assume another expert's output; they ask for it in their "Handoffs" section.
- Never accept work that contradicts docs/decisions/ without asking the user.
