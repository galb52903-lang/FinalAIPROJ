---
name: hazard-moderation
description: "Apply Circlo's prohibited-materials rules, hazard flagging, review queue and reporting. Use for listing rules, AI hazard prompts, moderation UI and policy text."
---

# Hazard moderation

## Rules (EPA RCRA, read 2026-12-14)

- A solid waste is hazardous if it is **listed** (F, K, P and U lists, 40 CFR part 261) or shows a **characteristic**: ignitability, corrosivity, reactivity or toxicity.
- Universal waste, such as batteries, also has special rules.
- Circlo is not a hazardous-waste broker or transporter.

## Prohibited on Circlo

- chemicals and solvents,
- drums or containers with unknown contents,
- batteries,
- fluorescent lamps and mercury devices,
- aerosol cans,
- pesticides,
- asbestos or suspected asbestos materials,
- lead-painted materials,
- wood of unknown treatment,
- oily or contaminated materials,
- medical waste,
- electronics.

## Flow

1. **The supplier declares** "This material is not hazardous, universal or regulated chemical waste". The checkbox is required.
2. **The AI flags.** `hazard_flag = true` when unsure. The listing becomes `pending_review` (decision 0004).
3. **Users report.** Three reports hide a listing until it is reviewed.
4. **The admin queue.** A super_admin sees flagged and reported items and can Approve, Reject (with a reason sent to the supplier) or Suspend the user. Every action goes to `audit_log`.

## Tone

Plain and neutral, for example "This listing needs a quick safety review before it goes live." Never accuse the user.
