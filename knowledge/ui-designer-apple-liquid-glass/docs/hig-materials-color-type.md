# Apple HIG for Sable: materials, color, typography, buttons

> Sources: https://developer.apple.com/design/human-interface-guidelines/materials · …/color · …/typography · …/buttons · …/accessibility · Retrieved 2026-12-14 (HIG JSON pages)

## Materials: the key rule

- **Apple has two kinds of material: Liquid Glass and standard materials.**
- **Liquid Glass is a functional layer for controls and navigation,** such as tab bars, sidebars and toolbars. It floats *above* the content layer.
- **"Don't use Liquid Glass in the content layer."** Circlo's listing cards, result rows, forms and message bubbles are therefore **not** glass. They use standard, opaque surfaces with grouping and separators.
- **"Use Liquid Glass effects sparingly."** In Circlo, that means the tab bar and floating action controls only.
- **Variants:**
  - **Regular** (default) blurs and adjusts luminosity, so labels stay legible. Circlo uses it for the tab bar.
  - **Clear** is highly translucent. Use it only over visually rich backgrounds such as photos. If the content is bright, consider a **dark dimming layer of 35%**.
- **Circlo measurement (`examples/contrast-check.mjs`):**
  - Clear glass over a black photo gives 2.53:1 for dark text, which fails.
  - With a 35% dimming layer over a bright photo, dark text gives 10.28:1 but white text gives 1.73:1.
  - **Conclusion:** keep clear glass for icon buttons on the photo viewer, with a solid circular backing. Measure every case.
- **Standard materials** convey structure in the content beneath the glass.

## Color

- **Glass has no colour of its own;** it takes colour from what is behind it. **Apply colour sparingly,** only for status or the primary action.
- **Don't give tab and button labels a colour similar to the content behind them.** Prefer monochrome labels on colourful content.
- **Never use colour alone.** Material category colours always come with an icon and a label.
- **Check light, dark and increased-contrast modes.**

## Typography

- **iOS default body text is 17 pt; the minimum is 11 pt.**
- **Avoid Ultralight, Thin and Light weights.** Prefer Regular, Medium, Semibold or Bold.
- **Use text styles that scale (Dynamic Type).** On the web, use `rem` and allow 200% enlargement (HIG Accessibility).

## Buttons and accessibility

- **Minimum control size is 44 × 44 pt on iOS,** with about 12 pt of padding around bezeled controls.
- **One prominent (accent) button per view,** for the most likely action. Distinguish options by *style*, not size.
- **Labels start with a verb:** "Publish listing", "Message supplier". Destructive actions use system red.
- **Contrast follows WCAG:** 4.5:1 for text and 3:1 for large text and UI parts. If the default can't reach it, provide an Increase Contrast variant.
