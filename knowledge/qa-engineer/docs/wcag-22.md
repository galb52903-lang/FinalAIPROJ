# WCAG 2.2: what changed and what Circlo checks

> Sources: https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/ · https://www.w3.org/TR/WCAG22/ · Retrieved 2026-12-14

- **Circlo targets level AA.** The 2.0 and 2.1 criteria carry over unchanged, except that **4.1.1 Parsing is obsolete and removed.**
- **New in 2.2:**

| Criterion | Level | Circlo check |
| --- | --- | --- |
| 2.4.11 Focus Not Obscured (Minimum) | AA | A focused field is never hidden behind the sticky tab bar or the keyboard. Use `scroll-padding-bottom` equal to the tab bar height. |
| 2.4.12 Focus Not Obscured (Enhanced) | AAA | — |
| 2.4.13 Focus Appearance | AAA | Nice to have: a 2 px focus ring |
| 2.5.7 Dragging Movements | AA | Photo reorder and the distance slider also have buttons or a text input |
| 2.5.8 Target Size (Minimum) | AA | **At least 24 × 24 CSS px**, or spaced so 24 px circles don't overlap. Circlo uses Apple's 44 pt anyway. |
| 3.2.6 Consistent Help | A | "Help" is in the same place (Profile tab) on every screen |
| 3.3.7 Redundant Entry | A | Never ask again for what the user already gave. Prefill the business city and ZIP. |
| 3.3.8 Accessible Authentication (Minimum) | AA | No cognitive test at login. Allow paste and password managers; "Continue with Google" helps. |
| 3.3.9 Accessible Authentication (Enhanced) | AAA | — |

- **Contrast (unchanged from 2.1):**
  - text 4.5:1;
  - large text and UI components 3:1.
- **Check contrast against the *worst-case* background** behind translucent bars (see `knowledge/ui-designer-apple-liquid-glass/examples/contrast-check.mjs`).
