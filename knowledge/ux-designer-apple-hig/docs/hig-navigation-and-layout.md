# Apple HIG for Wren: tab bars, layout, accessibility

> Sources: https://developer.apple.com/design/human-interface-guidelines/tab-bars · …/layout · …/accessibility · Retrieved 2026-12-14 (HIG JSON pages)

## Tab bars

- **The tab bar is for navigation between top-level sections,** not for actions.
  - **Circlo tabs:** Browse, Need, List, Messages, Account.
  - **Agents** appears only for super_admin. A different role means a different set, not a disabled tab.
- **Keep it visible** in every section. The exception is when a **modal** covers it, such as the Create listing flow.
- **Don't disable or hide tab buttons,** even when there is no content. Explain why the section is empty ("No messages yet. When a buyer contacts you, it appears here.").
- **Give each tab a symbol and a label;** use single words.
- **Use a badge only for critical new information,** such as an unread message count.
- **Fewer tabs are easier to use.** Five is Circlo's maximum.

## Layout

- **Group related items** with space, containers or separators.
- **Use progressive disclosure:** show the essentials and put the rest behind "More details".
- **Separate controls from content.** Liquid Glass controls float; content stays plain (see Sable's notes).
- **Respect safe areas** (notch, home indicator): `env(safe-area-inset-*)`.
- **Adapt to compact and regular widths:** phone first, then tablet and desktop.
- **Be ready for larger text.** Layouts must reflow at 200% text size, with no truncated labels.

## Accessibility (HIG)

- **Support larger text, at least 200%.**
- **Controls are at least 44 × 44 pt,** with about 12 pt of padding between them.
- **Meet contrast minimums.** Provide a higher-contrast scheme when Increase Contrast is on.
- **Never rely on colour alone.**
- **Support VoiceOver and Voice Control.** Visible labels match accessible names, so a user can say "Tap Publish listing".
