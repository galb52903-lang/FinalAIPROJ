---
name: apple-hig-design
description: "Design Circlo screens following Apple's Human Interface Guidelines, with Liquid Glass for controls and navigation only. Use for layout, navigation, typography, color, components and motion."
---

# Apple hig design

## Principles

Follow Apple HIG: https://developer.apple.com/design/human-interface-guidelines/

- Controls float above content. Content stays the focus.
- **Navigation.** A bottom tab bar on phones: Browse, Need, List, Messages, Account. The Agents tab is visible only to super_admin. Use a large title on top-level screens.
- **Type.** Default body 17 pt, minimum 11 pt. Avoid Ultralight, Thin and Light weights. Support text enlarged to 200%. Use the system font stack (`-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif`) with Dynamic-Type-like scaling. Body text at least 17 px on phones.
- **Materials (HIG Materials, read 2026-12-14).**
  - **Liquid Glass is only for the functional layer:** the tab bar, toolbars, floating buttons and sheets' controls. **Never use it in the content layer**, so listing cards, result rows and forms are not glass. HIG: "Don't use Liquid Glass in the content layer."
  - **Use it sparingly.**
  - Cards and content use **standard materials**: solid or near-solid surfaces with separators and grouping.
  - **The regular variant** (blur plus luminosity) is the default. **Use the clear variant only over visually rich backgrounds** such as photos, with a **dark dimming layer of about 35%** when the content is bright.
  - **Text on glass must still meet 4.5:1 contrast** on the worst-case background behind it.
  - Add a more opaque fallback for `prefers-reduced-transparency` and for browsers without `backdrop-filter`.
- **Tab bar (HIG Tab bars).** Keep it visible except under a modal. Never disable or hide a tab; explain empty sections instead. Use single-word labels under the symbols. Use a badge only for critical new information, such as unread messages.
- **Touch.** Targets of 44 × 44 pt (the iOS minimum in HIG Accessibility), with about 12 pt of padding between bezeled controls. Never go under 24 × 24 CSS px (WCAG 2.5.8).
- **Motion.** Subtle. Respect `prefers-reduced-motion`.
- **Circlo-specific.**
  - Material category colors always come with an icon and a label.
  - Match score as "Match 82" with a short reason list.
  - The CO2e badge says "≈ 2.4 t CO2e avoided (estimate)".

## Deliverables

- Design tokens (CSS custom properties).
- A component list with states (default, focus, pressed, disabled, loading, error, offline).
- Annotated screen specs for each flow.
