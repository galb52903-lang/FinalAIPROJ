# Writing Circlo copy, and the states every screen needs

> Sources: https://developer.apple.com/design/human-interface-guidelines/buttons (labels start with a verb) · https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/ · Circlo decisions 0004–0006 · Retrieved 2026-12-14

## Copy rules

- **Buttons start with a verb:** "Publish listing", "Message supplier", "Fill in myself".
- **Say what happened and what to do next.** No codes, no blame.
  - Bad: "Error 429".
  - Good: "You've used today's 10 AI identifications. Fill in the details yourself, or try again tomorrow."
- **Estimates are labelled as estimates:** "≈ 2.4 t CO2e avoided (estimate)", "Typical for HDPE near you".
- **Distances are straight-line:** "4 miles away", or "Less than 1 mile away" when under a mile.
- **Safety copy is calm and specific:** "This listing needs a quick safety review before it goes live. Most reviews take one business day."

## States checklist (every screen)

| State | Required |
| --- | --- |
| Loading | A skeleton or progress indicator, plus a status message announced once |
| Empty | Why it is empty, and the next action |
| Error | Plain words and a retry or alternative path |
| Offline | What still works (saved results) and what doesn't |
| Rate limited (429) | The limit, when it resets, and a manual alternative |
| Permission | 401 leads to sign-in. 403 says "You don't have access to this" without revealing more. |
| Success | Confirmation and the next step |

## WCAG 2.2 items Wren owns

- **2.5.7 Dragging Movements:** a non-drag alternative for every drag.
- **3.2.6 Consistent Help:** Help is in the same place on every screen.
- **3.3.7 Redundant Entry:** never ask for the same thing twice.
- **3.3.8 Accessible Authentication:** paste and password managers are allowed; no puzzles.
