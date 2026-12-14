// Account (Wren): who I am, my business, Log out (this device), Delete my account.
import { h, clear, button, banner, emptyState, loadingState, listGroup, listRow, openSheet, showToast, verifiedBadge } from '../ui/components.js';
import { dataErrorMessage, COPY } from '../ui/format.js';
import { failureView } from '../ui/marketplace.js';
import { getMyBusiness, deleteMyAccount } from '../data/business.js';
import { signOut } from '../auth.js';
import { navigate } from '../router.js';

export default async function render(root, { session, profile } = {}) {
  let alive = true;
  const page = h('div', { class: 'mk-page stack' });
  root.append(page);
  const email = session?.user?.email || '';
  const isAdmin = profile?.role === 'super_admin';

  async function draw() {
    clear(page);
    page.append(h('h1', { class: 'title-large' }, 'Account'), loadingState(2, 'Loading your account…'));
    let biz = null;
    try { biz = profile?.business_id ? await getMyBusiness() : null; } catch (err) {
      if (!alive) return;
      clear(page); page.append(h('h1', { class: 'title-large' }, 'Account'), failureView(err, { onRetry: draw, title: 'Your account didn’t load' })); return;
    }
    if (!alive) return;
    clear(page);
    page.append(h('h1', { class: 'title-large' }, 'Account'));
    page.append(listGroup([
      listRow({ title: 'Name', trailing: profile?.display_name || 'Not set' }),
      listRow({ title: 'Email', trailing: email || 'Not available' }),
      listRow({ title: 'Business', trailing: biz ? biz.name : 'None yet' }),
    ], { label: 'Your details' }));
    if (biz) {
      page.append(h('div', { class: 'row' }, verifiedBadge(biz.verification)), h('p', { class: 'text-secondary' }, [biz.city, biz.zip].filter(Boolean).join(' ') || 'No location added'));
      page.append(h('div', { class: 'stack' },
        button({ label: 'Edit business', href: '/business', variant: 'secondary', full: true }),
        button({ label: 'My listings', href: '/my-listings', variant: 'secondary', full: true }),
        button({ label: 'Needs', href: '/needs', variant: 'secondary', full: true })));
    } else {
      page.append(emptyState({ title: 'Add your business', body: 'Buyers see your business name on your listings. You need one to list or message.', action: button({ label: 'Add your business', href: '/business?next=/account' }) }));
    }
    page.append(h('p', { class: 'text-footnote text-secondary' }, 'Questions? See ', h('a', { href: '/how-it-works' }, 'How it works'), ' or the ', h('a', { href: '/policy' }, 'listing policy'), '.'));

    const logout = button({ label: 'Log out', variant: 'secondary', full: true, onClick: async () => {
      logout.setLoading(true);
      const r = await signOut();
      logout.setLoading(false);
      if (r?.ok === false) { showToast(r.message || COPY.generic, { tone: 'error' }); return; }
      showToast('You’re logged out on this device.', { tone: 'success' });
      navigate('/', { replace: true });
    } });
    page.append(h('div', { class: 'stack' }, logout));

    page.append(h('section', { class: 'mk-danger stack', 'aria-labelledby': 'del-h' },
      h('h2', { id: 'del-h' }, 'Delete my account'),
      h('p', { class: 'text-secondary' }, isAdmin ? 'Admin accounts can’t be deleted here. Contact the Circlo team.' : 'This removes your business, your listings and their photos for good. Your messages stay in other people’s conversations, but your name is taken off them.'),
      isAdmin ? null : button({ label: 'Delete my account', variant: 'destructive', onClick: confirmDelete })));
  }

  function confirmDelete() {
    const err = h('div');
    const del = button({ label: 'Delete everything', variant: 'destructive', full: true, onClick: async () => {
      clear(err); del.setLoading(true);
      try {
        await deleteMyAccount();
        sheet.close();
        showToast('Your account was deleted.', { tone: 'success' });
        navigate('/', { replace: true });
      } catch (e) { err.append(banner(dataErrorMessage(e, 'account'), { tone: 'danger' })); del.setLoading(false); }
    } });
    const sheet = openSheet({ title: 'Delete your account?', content: h('div', { class: 'stack' },
      h('p', null, 'This can’t be undone. We’ll delete:'),
      h('ul', null, h('li', null, 'your business and contact details'), h('li', null, 'every listing and its photos'), h('li', null, 'your needs')),
      h('p', null, 'Messages you sent stay in the other business’s conversation, without your name.'),
      err, del, button({ label: 'Keep my account', variant: 'secondary', full: true, onClick: () => sheet.close() })) });
  }

  await draw();
  return () => { alive = false; };
}
