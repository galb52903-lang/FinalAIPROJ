// /policy: what can and cannot be listed on Circlo, how safety review and reports work (Ruth).
// Plain text through components.js (textContent only). Source: docs/06, decision 0004, EPA RCRA basics.
// It names categories, never the keywords the automatic check looks for.
import { h, clear, banner } from '../ui/components.js';
import { PROHIBITED_ITEMS, DECLARATION_TEXT, REVIEW_NOTICE } from '../lib/prescreen.js';

export const SOURCES = Object.freeze([
  { label: 'EPA: Learn the Basics of Hazardous Waste', href: 'https://www.epa.gov/hw/learn-basics-hazardous-waste' },
  { label: 'EPA: Defining Hazardous Waste (listed and characteristic wastes)', href: 'https://www.epa.gov/hw/defining-hazardous-waste-listed-characteristic-and-mixed-radiological-wastes' },
]);

const VERIFICATION = [
  ['New account', 'Browse listings.'],
  ['Email confirmed', 'Confirm your email or continue with Google to list materials, send messages and use photo identification within the daily limit.'],
  ['Verified business', 'Our team checks your business name and address against a public registry. Your listings show a Verified badge, rank a little higher in matches, and get a higher daily photo-identification limit.'],
];

function section(title, ...children) {
  const id = `policy-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return h('section', { class: 'policy__section', 'aria-labelledby': id }, h('h2', { id }, title), ...children);
}

const external = (s) => h('a', { href: s.href, rel: 'noopener noreferrer', target: '_blank' }, s.label,
  h('span', { class: 'visually-hidden' }, ' (opens in a new tab)'));

export default async function render(root) {
  clear(root);
  root.append(h('article', { class: 'policy stack' },
    h('h1', null, 'Listing policy'),
    h('p', { class: 'policy__lede' },
      'Circlo helps businesses pass on surplus materials. It is not a hazardous-waste broker or transporter, '
      + 'so some materials can’t be listed. These rules keep buyers, sellers and their crews safe.'),

    section('What you can’t list',
      h('p', null, 'Don’t list any of the following, even if it is new, sealed or free:'),
      h('ul', { class: 'policy__list' }, PROHIBITED_ITEMS.map((item) =>
        h('li', null, h('strong', null, item.title), h('span', { class: 'text-secondary' }, ` ${item.why}`)))),
      h('p', null, 'If you aren’t sure whether something is hazardous, don’t list it. The business that produces a '
        + 'waste is responsible for deciding whether it is hazardous, and your state environmental agency can help.')),

    section('The declaration on every listing',
      h('p', null, 'Before a listing can go live, you confirm:'),
      h('blockquote', { class: 'policy__declaration' }, DECLARATION_TEXT),
      h('p', null, 'You can’t publish without it. Only tick it if it is true.')),

    section('How safety review works',
      h('ol', { class: 'policy__steps' },
        h('li', null, 'When you publish, Circlo checks the photos and description for signs of a material on the list above.'),
        h('li', null, 'If anything is unclear, the listing waits for a person to look at it. You’ll see: ', h('q', null, REVIEW_NOTICE)),
        h('li', null, 'A Circlo reviewer then publishes the listing or explains why it can’t be listed.')),
      h('p', null, 'If a listing is not approved, you can read the reviewer’s note under My listings.'),
      h('p', null, 'Automatic checks never approve a listing on their own, and a held listing is not an accusation. '
        + 'Most held listings are fine and go live after review. If you edit a reviewed listing, it is checked again.')),

    section('Reporting a listing',
      h('p', null, 'Signed-in users can tap Report on any listing. Choose a reason and add details if you can. '
        + 'The supplier does not see who reported it.'),
      h('p', null, 'When three different people report a listing, it is paused until a reviewer looks at it.'),
      h('p', null, 'Please report only real problems. Reports used to harm a competitor can lead to account review.')),

    section('Verification levels',
      h('dl', { class: 'policy__levels' }, VERIFICATION.flatMap(([term, desc]) => [h('dt', null, term), h('dd', null, desc)]))),

    section('If you have hazardous or universal waste',
      h('p', null, 'Use a licensed hazardous-waste hauler or a universal-waste recycler. Your state environmental agency '
        + 'can point you to one. These EPA pages explain the basics:'),
      h('ul', { class: 'policy__sources' }, SOURCES.map((s) => h('li', null, external(s))))),

    banner('This page is a plain-language summary of Circlo’s rules, not legal advice.', { tone: 'info' }),
  ));
}
