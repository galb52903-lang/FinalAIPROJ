// Resources (Wren): every link the project relies on, grouped. External links open in a new tab and say so.
import { h } from '../ui/components.js';
import { externalLink } from '../ui/marketplace.js';
import { setTitle } from '../router.js';

export const REPO_URL = 'https://github.com/galb52903-lang/FinalAIPROJ';

/** [group, intro, [[label, url, note]]]. URLs come from the project's research notes (retrieved 2026-12-14). */
export const RESOURCES = Object.freeze([
  ['Circlo', 'The code for this app.', [
    ['Circlo on GitHub', REPO_URL, 'Source code, research notes and decisions'],
  ]],
  ['Hosting and data', 'Where Circlo runs and stores data.', [
    ['Netlify: Functions overview', 'https://docs.netlify.com/build/functions/overview/', 'Server code for AI, matching and prices'],
    ['Netlify: Environment variables', 'https://docs.netlify.com/build/environment-variables/overview/', 'Where secret keys are kept'],
    ['Netlify: Custom headers', 'https://docs.netlify.com/manage/routing/headers/', 'Security headers'],
    ['Supabase: Row Level Security', 'https://supabase.com/docs/guides/database/postgres/row-level-security', 'Who can read and change which rows'],
    ['Supabase: Storage access control', 'https://supabase.com/docs/guides/storage/security/access-control', 'Private listing photos'],
    ['Supabase: Auth passwords', 'https://supabase.com/docs/guides/auth/passwords', 'Email and password sign-in'],
    ['Supabase: Sign in with Google', 'https://supabase.com/docs/guides/auth/social-login/auth-google', 'Continue with Google'],
  ]],
  ['AI', 'How the AI drafts listings.', [
    ['Claude API: Messages', 'https://platform.claude.com/docs/en/api/messages', 'The API behind photo identification'],
    ['Claude API: Vision', 'https://platform.claude.com/docs/en/build-with-claude/vision', 'Reading photos'],
    ['Claude API: Structured outputs', 'https://platform.claude.com/docs/en/build-with-claude/structured-outputs', 'Drafts follow a fixed shape'],
  ]],
  ['Data sources', 'Where prices, places and CO2e figures come from.', [
    ['Open-Meteo Geocoding API', 'https://open-meteo.com/en/docs/geocoding-api', 'City and ZIP lookups'],
    ['Open-Meteo terms', 'https://open-meteo.com/en/terms', 'Terms of use'],
    ['BLS Producer Price Index', 'https://www.bls.gov/ppi/', 'Price trends'],
    ['BLS Public Data API', 'https://www.bls.gov/developers/', 'How we read prices'],
    ['EPA Waste Reduction Model (WARM)', 'https://www.epa.gov/waste-reduction-model', 'CO2e avoided estimates'],
    ['EPA: Learn the basics of hazardous waste', 'https://www.epa.gov/hw/learn-basics-hazardous-waste', 'Why some materials can’t be listed'],
    ['EPA: Defining hazardous waste', 'https://www.epa.gov/hw/defining-hazardous-waste-listed-characteristic-and-mixed-radiological-wastes', 'Listed and characteristic wastes'],
  ]],
  ['Design and accessibility', 'How Circlo is designed.', [
    ['Apple Human Interface Guidelines', 'https://developer.apple.com/design/human-interface-guidelines/', 'Layout, navigation and controls'],
    ['Apple HIG: Materials', 'https://developer.apple.com/design/human-interface-guidelines/materials', 'Where glass is and isn’t used'],
    ['Apple HIG: Tab bars', 'https://developer.apple.com/design/human-interface-guidelines/tab-bars', 'The bottom tab bar'],
    ['WCAG 2.2', 'https://www.w3.org/TR/WCAG22/', 'The accessibility standard we test against'],
    ['What’s new in WCAG 2.2', 'https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/', 'Target size, focus and sign-in rules'],
    ['MDN: Making PWAs installable', 'https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable', 'Install to your home screen'],
  ]],
  ['Security and testing', 'How Circlo is kept safe and checked.', [
    ['OWASP Top Ten', 'https://owasp.org/www-project-top-ten/', 'Common web risks'],
    ['OWASP: Content Security Policy cheat sheet', 'https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html', 'Script and image rules'],
    ['OWASP: File upload cheat sheet', 'https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html', 'Photo uploads'],
    ['Playwright: Accessibility testing', 'https://playwright.dev/docs/accessibility-testing', 'Automated checks'],
    ['Playwright: Emulation', 'https://playwright.dev/docs/emulation', 'Phone-size testing'],
  ]],
]);

export default async function render(root) {
  setTitle('Resources');
  const groups = RESOURCES.map(([title, intro, links], i) => {
    const id = `res-${i}`;
    return h('section', { 'aria-labelledby': id, class: 'stack' },
      h('h2', { id }, title), h('p', { class: 'text-secondary' }, intro),
      h('ul', { class: 'mk-links' }, links.map(([label, url, note]) => h('li', null, externalLink(url, label), h('span', { class: 'text-secondary text-subhead' }, ` ${note}`)))));
  });
  root.append(h('div', { class: 'mk-page stack' },
    h('h1', { class: 'title-large' }, 'Resources'),
    h('p', { class: 'text-secondary' }, 'The official sources Circlo relies on. Links open in a new tab.'),
    ...groups,
    h('p', { class: 'text-footnote text-secondary' }, 'Location data by Open-Meteo.com (', externalLink('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0'), ').')));
}
