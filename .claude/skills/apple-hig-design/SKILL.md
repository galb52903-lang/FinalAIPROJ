---
name: apple-hig-design
description: "Design Circlo screens following Apple's Human Interface Guidelines, with Apple-style translucent materials. Use for layout, navigation, typography, color, components and motion."
---

# Apple hig design

## Principles

Follow Apple HIG: https://developer.apple.com/design/human-interface-guidelines/

- Clarity, deference to content, depth.
- **Navigation.** A bottom tab bar on phones: Browse, Need, List, Messages, Account. The Agents tab is visible only to super_admin. Use a large title on top-level screens.
- **Type.** The system font stack (`-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif`) with Dynamic-Type-like scaling. Body text at least 17 px on phones.
- **Materials.** Translucent "glass" bars and cards (backdrop blur with a tinted fill). **Text on glass must still meet 4.5:1 contrast** on the worst-case background behind it. Add a more opaque fallback for `prefers-reduced-transparency` and for browsers without `backdrop-filter`.
- **Touch.** Targets of 44 × 44 pt where possible, never under 24 × 24 CSS px.
- **Motion.** Subtle. Respect `prefers-reduced-motion`.
- **Circlo-specific.**
  - Material category colors always come with an icon and a label.
  - Match score as "Match 82" with a short reason list.
  - The CO2e badge says "≈ 2.4 t CO2e avoided (estimate)".

## Deliverables

- Design tokens (CSS custom properties).
- A component list with states (default, focus, pressed, disabled, loading, error, offline).
- Annotated screen specs for each flow.
