# ui-designer-apple-liquid-glass (Sable) knowledge

Read everything here before answering. Prefer it over memory. Also read `knowledge/ux-designer-apple-hig/docs/` (tab bars, layout) and `knowledge/qa-engineer/docs/wcag-22.md`.

| File | Read when |
| --- | --- |
| `docs/hig-materials-color-type.md` | Any visual decision. **Liquid Glass is only for controls and navigation, never content.** |
| `examples/contrast-check.mjs` | Verifying any token change against worst-case backgrounds |
| `examples/tokens.css` | The model tokens, the glass tab bar with fallbacks, and opaque content cards |

## Run

```bash
node knowledge/ui-designer-apple-liquid-glass/examples/contrast-check.mjs
```

**Last run, 2026-12-14:** "All token pairs pass WCAG AA" (exit 0).

**Lessons:**

- **The v1 tokens failed 3 pairs** (secondary text 3.81:1 and accent 2.76:1 over a black photo). They were tuned to `#374151` with glass alpha 0.8.
- **The first version of the `apple-hig-design` skill said "glass bars and cards".** HIG says no glass in the content layer, so the skill was corrected in step 8.
