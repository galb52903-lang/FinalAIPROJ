// Small DOM helpers shared by the auth pages (Kit). Text only goes in through Sable's h() / textContent.
const SVG_NS = 'http://www.w3.org/2000/svg';
const STYLESHEET = '/css/pages/auth.css';

// auth.css is loaded on first use unless index.html already links it. Same-origin, so CSP style-src 'self' allows it.
export function ensureAuthStyles(doc = globalThis.document) {
  if (!doc?.head || doc.querySelector?.(`link[href="${STYLESHEET}"]`)) return;
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = STYLESHEET;
  doc.head.append(link);
}

// The multicolour Google "G" (18 px). Static path data built with createElementNS; no markup parsing.
// UNVERIFIED against Google's branding guidelines (could not be opened in step 11): check before launch.
export function googleMark(doc = globalThis.document) {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('class', 'auth__google-mark');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const paths = [
    ['#EA4335', 'M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z'],
    ['#4285F4', 'M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z'],
    ['#FBBC05', 'M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z'],
    ['#34A853', 'M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z'],
  ];
  for (const [fill, d] of paths) {
    const p = doc.createElementNS(SVG_NS, 'path');
    p.setAttribute('fill', fill);
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

// Move focus to the first field that has an error (WCAG 3.3.1; the spec asks for this).
export function focusField(fieldEl) {
  const input = fieldEl?.input ?? fieldEl;
  input?.focus?.();
}

export const SHOW_OFFLINE = 'You’re offline. Connect to sign in.';
