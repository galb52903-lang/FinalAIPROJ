// Worked example: check text contrast on Circlo's glass tab bar against the worst background.
// Run: node knowledge/ui-designer-apple-liquid-glass/examples/contrast-check.mjs
// WCAG 2.2 AA (and Apple HIG accessibility): 4.5:1 for normal text, 3:1 for large text and UI parts.
// Apple HIG materials: Liquid Glass is for controls and navigation (tab bars, toolbars), NOT the content layer.
// A translucent fill composites over whatever scrolls beneath, so test the darkest and lightest content.

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// Alpha-composite a fill (rgba) over a background (rgb). Blur does not change the average colour much,
// so compositing over a solid worst-case colour is a fair approximation.
export const over = ([r, g, b, a], bg) => bg.map((c, i) => Math.round([r, g, b][i] * a + c * (1 - a)));

// Design tokens (light theme).
export const TOKENS = {
  // v1 used textSecondary #4b5563 and glass alpha 0.72: 3 pairs failed over dark photos (see README).
  text: '#111827', textSecondary: '#374151', accent: '#0f766e', onAccent: '#ffffff',
  glassFill: [255, 255, 255, 0.8], // regular glass: bright, mostly opaque fill
  glassFillReduced: [255, 255, 255, 0.94], // prefers-reduced-transparency fallback
};

const worstBackgrounds = { 'black photo': [0, 0, 0], 'dark teal photo': [6, 60, 56], 'white page': [255, 255, 255] };

let failures = 0;
const check = (label, fg, bg, min) => {
  const ratio = contrast(hex(fg), bg);
  const ok = ratio >= min;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${ratio.toFixed(2)}:1 (need ${min}) ${label}`);
};

for (const [name, bg] of Object.entries(worstBackgrounds)) {
  const surface = over(TOKENS.glassFill, bg);
  check(`tab label on glass over ${name}`, TOKENS.text, surface, 4.5);
  check(`secondary text on glass over ${name}`, TOKENS.textSecondary, surface, 4.5);
  check(`accent icon on glass over ${name}`, TOKENS.accent, surface, 3);
}
check('white text on accent button', TOKENS.onAccent, hex(TOKENS.accent), 4.5);

// Try a clearer glass (alpha 0.35) to see why "clear" glass needs a dimming layer or rich backgrounds only.
const clear = over([255, 255, 255, 0.35], worstBackgrounds['black photo']);
console.log(`(info) text on CLEAR glass over black: ${contrast(hex(TOKENS.text), clear).toFixed(2)}:1 -> use regular glass or add a dimming layer`);

// HIG: clear glass over BRIGHT content -> consider a dark dimming layer of ~35% opacity. Measure both label colours.
const dimmed = over([0, 0, 0, 0.35], worstBackgrounds['white page']);
const clearOverDimmed = over([255, 255, 255, 0.35], dimmed);
for (const [label, fg] of [['dark text', TOKENS.text], ['white text', '#ffffff']]) {
  console.log(`(info) ${label} on CLEAR glass over a bright photo with a 35% dimming layer: ${contrast(hex(fg), clearOverDimmed).toFixed(2)}:1`);
}

process.exitCode = failures ? 1 : 0;
console.log(failures ? `${failures} failing pairs` : 'All token pairs pass WCAG AA');
