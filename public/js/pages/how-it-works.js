// How it works (Wren). Plain words: what happens, what the numbers mean, what is an estimate.
import { h, button, card, listGroup, listRow } from '../ui/components.js';
import { externalLink, EPA_WARM_URL } from '../ui/marketplace.js';
import { setTitle } from '../router.js';

const steps = (items) => h('ol', { class: 'mk-steps' }, items.map(([t, b]) => h('li', null, h('strong', null, t), h('span', { class: 'text-secondary' }, ` ${b}`))));
const section = (id, title, ...kids) => h('section', { 'aria-labelledby': id, class: 'stack' }, h('h2', { id }, title), ...kids);

export default async function render(root) {
  setTitle('How it works');
  root.append(h('div', { class: 'mk-page stack' },
    h('h1', { class: 'title-large' }, 'How Circlo works'),
    h('p', { class: 'text-secondary' }, 'Circlo helps businesses pass surplus industrial materials to someone who can use them, instead of sending them to landfill.'),

    section('sup', 'If you have material to list',
      steps([
        ['Take a photo.', 'Good light, whole pile in frame. Up to 3 photos.'],
        ['Check the draft.', 'Our AI suggests the material, grade, condition and quantity. It can be wrong, so you confirm every detail.'],
        ['Set a price and pickup.', 'Or choose Free. We show how your price compares.'],
        ['Publish.', 'You confirm the material isn’t hazardous. Some listings get a quick safety review first.'],
      ])),

    section('buy', 'If you’re looking for material',
      steps([
        ['Search.', 'By material, quantity and distance. You don’t need an account to browse.'],
        ['Post a need.', 'Say what you want, how much, how far and your budget. We rank listings that fit.'],
        ['Message the supplier.', 'Sign in, then agree price and pickup in the conversation.'],
      ])),

    section('numbers', 'What the numbers mean',
      h('h3', null, 'Match score'),
      h('p', null, 'A score from 0 to 100 for how well a listing fits your need. It looks at material, distance, quantity, price, condition, how verified the supplier is, and timing. Each match shows its top reasons, for example “Same material (HDPE)”.'),
      h('h3', null, 'Price insight'),
      h('p', null, 'We compare the price with similar listings nearby from the last 90 days: below, typical or above. When there aren’t enough listings, we say so. We also show the 12-month change in U.S. producer prices for a related material. That figure is a trend, not a quote, and it’s preliminary.'),
      h('h3', null, 'CO2e avoided'),
      h('p', null, 'An estimate of the greenhouse gases saved when a material is reused instead of landfilled, using the EPA’s WARM model. It’s a rough guide, not a certified figure. ', externalLink(EPA_WARM_URL, 'About the EPA WARM model'), '.'),
      h('h3', null, 'Distance'),
      h('p', null, 'Distances are straight-line, not driving, and a ZIP code counts as the middle of its city. Treat them as approximate.')),

    section('safe', 'Safety and privacy',
      h('p', null, 'Circlo isn’t a hazardous-waste broker, so chemicals, batteries, asbestos and other regulated materials can’t be listed. If the AI or a keyword check is unsure, a person reviews the listing before it goes live. Three reports from different people also pause a listing for review.'),
      h('p', null, h('a', { href: '/policy' }, 'Read the listing policy'), '.'),
      h('p', null, 'Photos are private and shown through short-lived links. Contact details are visible only to people who are signed in. You can delete your account any time from Account.')),

    section('more', 'Want to see our sources?',
      button({ label: 'Resources and links', href: '/resources', variant: 'secondary' }),
      h('p', { class: 'text-footnote text-secondary' }, 'Location data by Open-Meteo.com (CC BY 4.0).'))));
}
