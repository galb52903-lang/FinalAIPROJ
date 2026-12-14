---
name: accessibility-wcag22
description: "Make Circlo meet WCAG 2.2 level AA and verify it. Use when designing, building or testing any UI."
---

# Accessibility wcag22

## Checklist (W3C WCAG 2.2, published 5 Oct 2023, updated 12 Dec 2024)

- **Contrast.** 4.5:1 for text and 3:1 for large text and UI components. Check it on the glass backgrounds.
- **Non-text content.** Alt text on every listing photo (prefilled from the AI description, editable).
- **Use of color.** Never color alone. Scores, statuses and categories have text.
- **Focus.** A visible focus ring that is not hidden by sticky headers or bars (2.4.11 Focus Not Obscured).
- **Target size.** At least 24 × 24 CSS px (2.5.8 Target Size, Minimum).
- **Keyboard.** Every flow works by keyboard: browse, list, match, message, approve.
- **Forms.** Visible labels, errors tied to fields, no time limits, and no re-entering information already given (3.3.7 Redundant Entry).
- **Authentication.** Login works with password managers and paste (3.3.8 Accessible Authentication).
- **Live regions.** Streaming chat uses `aria-live="polite"` on the finished message, not every token. Toasts use `role="status"`.
- **Motion.** Respect `prefers-reduced-motion`.

## Verify

- Run axe-core in Playwright on every page and state.
- Do manual VoiceOver (iOS) and TalkBack (Android) passes before release.
