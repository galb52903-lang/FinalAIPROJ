// Not found (Wren).
import { h, button, emptyState } from '../ui/components.js';

export default async function render(root) {
  root.append(h('div', { class: 'mk-page' }, emptyState({
    title: 'We couldn’t find that page',
    body: 'The link may be old or mistyped. Try browsing materials instead.',
    action: button({ label: 'Browse materials', href: '/' }), iconName: 'box',
  })));
}
