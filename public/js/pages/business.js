// /business (Kit): "Tell us about your business" on first sign-in, then the edit form, plus the account
// block (name, email, Log out on this device only). One business per user (decision 0014); the business
// is created through rpc create_business, and profiles.business_id is set there, never by the browser.
import * as defaultUi from '../ui/components.js';
import * as defaultAuth from '../auth.js';
import { ensureAuthStyles, focusField } from '../lib/auth-ui.js';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE = /^[0-9 +().-]{7,25}$/; // the same rules as the business_contacts check constraints
const ZIP = /^[0-9]{5}$/;

// Mirrors the database checks (businesses.name 2..120, city <= 80, zip 5 digits, contact email/phone formats).
export function validateBusiness(input) {
  const v = {
    name: (input.name ?? '').trim(),
    city: (input.city ?? '').trim(),
    zip: (input.zip ?? '').trim(),
    email: (input.email ?? '').trim(),
    phone: (input.phone ?? '').trim(),
  };
  const errors = {};
  if (v.name.length < 2 || v.name.length > 120) errors.name = 'Enter your business name (2 to 120 characters).';
  if (!v.city) errors.city = 'Enter your city.';
  else if (v.city.length > 80) errors.city = 'Use 80 characters or fewer.';
  if (!ZIP.test(v.zip)) errors.zip = 'Enter a 5-digit ZIP code.';
  if (!EMAIL.test(v.email) || v.email.length > 254) errors.email = 'Enter a valid contact email.';
  if (v.phone && !PHONE.test(v.phone)) errors.phone = 'Use digits, spaces, + ( ) . - only (7 to 25 characters).';
  return { ok: Object.keys(errors).length === 0, errors, values: v };
}

export function saveErrorMessage(err, online = true) {
  if (!online) return 'You’re offline. Connect and try again.';
  switch (err?.code) {
    case '28000': return 'Your session ended. Log in again.';
    case '23505': return 'You already have a business on this account.';
    case '23514': return 'Check the highlighted fields and try again.';
    default: return 'We couldn’t save your business. Try again.';
  }
}

// Best effort: turn the ZIP into lat/lon so distance matching works. Never blocks saving.
async function locate(zip, geocode) {
  try {
    const mod = geocode ?? (await import('../lib/geocode.js'));
    const place = await mod.resolvePlace(zip);
    return place && Number.isFinite(place.lat) && Number.isFinite(place.lon) ? { lat: place.lat, lon: place.lon } : null;
  } catch {
    return null;
  }
}

export default async function render(root, ctx = {}, deps = {}) {
  const ui = deps.ui ?? defaultUi;
  const auth = deps.auth ?? defaultAuth;
  const navigate = deps.navigate ?? ((...a) => import('../router.js').then((m) => m.navigate(...a)));
  const isOnline = deps.isOnline ?? (() => globalThis.navigator?.onLine !== false);
  const { h, clear, button, field } = ui;
  ensureAuthStyles();

  const query = ctx.query ?? {};
  const next = auth.safeNext(query.next ?? '/');
  const session = ctx.session ?? (await auth.getSession());
  const data = deps.data ?? (await import('../data/business.js'));

  const showLoadError = () => {
    clear(root);
    root.append(isOnline() ? ui.errorState({ title: 'We couldn’t load your business', onRetry: () => render(root, ctx, deps) }) : ui.offlineState({ onRetry: () => render(root, ctx, deps) }));
  };

  let profile = ctx.profile ?? null;
  let business = null;
  try {
    profile = await auth.getProfile({ refresh: true });
    business = profile?.business_id ? await data.getMyBusiness() : null;
  } catch {
    showLoadError();
    return undefined;
  }

  const creating = !business;
  const heading = h('h1', { tabindex: '-1' }, creating ? 'Tell us about your business' : 'Your business');
  const status = h('div', { class: 'auth__status' });
  const initial = {
    name: business?.name ?? '', city: business?.city ?? '', zip: business?.zip ?? '',
    email: business?.contact?.email ?? session?.user?.email ?? '', phone: business?.contact?.phone ?? '',
  };
  const fields = {
    name: field({ id: 'biz-name', label: 'Business name', required: true, value: initial.name, attrs: { autocomplete: 'organization', name: 'organization', maxlength: 120 } }),
    city: field({ id: 'biz-city', label: 'City', required: true, value: initial.city, attrs: { autocomplete: 'address-level2', name: 'city', maxlength: 80 } }),
    zip: field({ id: 'biz-zip', label: 'ZIP code', required: true, value: initial.zip, attrs: { autocomplete: 'postal-code', inputmode: 'numeric', name: 'zip', maxlength: 5 } }),
    email: field({ id: 'biz-email', label: 'Contact email', type: 'email', required: true, value: initial.email, attrs: { autocomplete: 'email', inputmode: 'email', name: 'email' } }),
    phone: field({ id: 'biz-phone', label: 'Phone (optional)', type: 'tel', value: initial.phone, attrs: { autocomplete: 'tel', inputmode: 'tel', name: 'phone' } }),
  };
  const save = button({ label: creating ? 'Save business' : 'Save changes', type: 'submit', full: true });

  const form = h('form', { class: 'auth__form', novalidate: true, onSubmit: async (event) => {
    event.preventDefault();
    if (save.getAttribute('aria-busy') === 'true') return;
    Object.values(fields).forEach((f) => f.setError(null));
    clear(status);
    const check = validateBusiness(Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.value()])));
    if (!check.ok) {
      const first = Object.keys(fields).find((k) => check.errors[k]);
      for (const k of Object.keys(check.errors)) fields[k].setError(check.errors[k]);
      return focusField(fields[first]);
    }
    const v = check.values;
    save.setLoading(true);
    try {
      const placeNeeded = creating || v.zip !== initial.zip || business?.lat == null;
      if (creating) {
        await data.createBusiness({ name: v.name, city: v.city, zip: v.zip, email: v.email, phone: v.phone || null });
      }
      const place = placeNeeded ? await locate(v.zip, deps.geocode) : null;
      const patch = { ...(creating ? {} : { name: v.name, city: v.city, zip: v.zip, email: v.email, phone: v.phone || null }), ...(place ?? {}) };
      if (Object.keys(patch).length) {
        // After create_business the business exists, so a failed location update must not look like a failed save.
        if (creating) await data.updateMyBusiness(patch).catch(() => { place.failed = true; });
        else await data.updateMyBusiness(patch);
      }
      await auth.getProfile({ refresh: true });
      ui.showToast(creating ? 'Business saved.' : 'Changes saved.', { tone: 'success' });
      if (placeNeeded && (!place || place.failed)) ui.showToast('We couldn’t look up that ZIP yet, so distance matching is limited. Save again later to retry.', { tone: 'info' });
      if (creating) await navigate(next, { replace: true });
      else return render(root, ctx, deps);
    } catch (err) {
      save.setLoading(false);
      if (err?.code === '23505') {
        // Already has a business (another tab): carry on to where the user was going.
        await auth.getProfile({ refresh: true });
        if (query.next) return navigate(next, { replace: true });
        return render(root, ctx, deps);
      }
      status.append(ui.banner(saveErrorMessage(err, isOnline()), { tone: 'danger' }));
    }
  } },
  h('div', { class: 'business-form__row' }, fields.name, fields.zip),
  fields.city, fields.email, fields.phone, save);

  const account = h('section', { class: 'auth', 'aria-labelledby': 'biz-account' },
    h('h2', { id: 'biz-account' }, 'Account'),
    h('p', { class: 'auth__lead' }, profile?.display_name ? h('span', null, h('strong', null, profile.display_name), h('br')) : null, session?.user?.email ?? ''),
    button({ label: 'Log out', variant: 'secondary', full: true, onClick: async () => {
      await auth.signOut();
      ui.showToast('You’re logged out on this device.', { tone: 'success' });
      await navigate('/', { replace: true });
    } }));

  clear(root);
  root.append(h('div', { class: 'business-form' },
    heading,
    h('p', { class: 'auth__lead' }, 'Buyers see your contact details only after they sign in.'),
    status, form,
    creating ? h('p', { class: 'auth__links' }, button({ label: 'Not now', variant: 'plain', onClick: () => navigate('/', { replace: true }) })) : null,
    account));
  heading.focus?.();
  return undefined;
}
