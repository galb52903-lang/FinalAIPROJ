// Create listing (Wren). Steps: 1 Add photos, 2 Identifying, 3 Check the details, 4 Price and pickup,
// 5 Declare and publish, then Published or In review. The AI only drafts: the supplier confirms every field.
// /sell starts fresh; /sell/:id edits an existing draft or listing (steps 3 to 5).
import { h, clear, button, field, select, banner, spinner, offlineState, errorState, emptyState, icon, listGroup, listRow } from '../ui/components.js';
import {
  CATEGORIES, CONDITIONS, UNITS, validateListing, identifyOutcome, uncertainFormFields, draftToForm, dataErrorMessage,
  isOfflineError, qty, money, parseNumber, normalizePlace, co2e, COPY,
} from '../ui/format.js';
import { insightBlock, co2eBlock } from '../ui/marketplace.js';
import { pickPhotos } from '../lib/camera.js';
import { listingNeedsReview, DECLARATION_TEXT, REVIEW_NOTICE, PROHIBITED_ITEMS } from '../lib/prescreen.js';
import { getListing, photoUrls, createDraftListing, updateListing, publishListing, searchListings } from '../data/listings.js';
import { getMyBusiness, updateMyBusiness } from '../data/business.js';
import { loadInsightData, priceInsight, co2eAvoided } from '../lib/insight.js';
import { setTitle } from '../router.js';

const TITLES = { photos: 'Add photos', identifying: 'Identifying your material…', details: 'Check the details', price: 'Price and pickup', declare: 'Declare and publish' };
const ORDER = ['photos', 'identifying', 'details', 'price', 'declare'];
const MAX_PHOTOS = 3;

export default async function render(root, { params, profile } = {}) {
  let alive = true;
  let abort = null;
  const blobUrls = [];
  const st = {
    step: 'photos', listingId: params?.id || null, files: [], uploaded: false, paths: [], existingUrls: [], note: '',
    form: { title: '', category: 'other', subtype: '', description: '', condition: '', quantity: '', unit: '', weight: '', warm_material: '', price: '', free: false, pickup: '', location: '' },
    uncertain: new Set(), questions: [], lowConfidence: false, hazard: false, notice: null, business: null, data: null, comparables: null,
    coords: null, result: null,
  };

  if (!navigator.onLine) {
    root.append(h('div', { class: 'mk-page' }, offlineState({ title: 'You need a connection to create a listing', body: 'Connect to the internet and try again. Nothing has been lost.', onRetry: () => location.reload() })));
    return;
  }
  root.append(h('div', { class: 'mk-page' }, spinner('Loading…')));
  try {
    st.business = await getMyBusiness();
    if (!st.business) { clear(root); root.append(h('div', { class: 'mk-page' }, emptyState({ title: 'Add your business first', body: 'Buyers need to know who they are dealing with.', action: button({ label: 'Add your business', href: '/business?next=/sell' }) }))); return; }
    st.form.location = st.business.zip || st.business.city || '';
    loadInsightData().then((d) => { st.data = d; }).catch(() => { st.data = null; });
    if (st.listingId) {
      const l = await getListing(st.listingId);
      if (!l || l.business_id !== st.business.id) { clear(root); root.append(h('div', { class: 'mk-page' }, emptyState({ title: 'We couldn’t find that listing', body: 'It may have been deleted.', action: button({ label: 'My listings', href: '/my-listings', variant: 'secondary' }) }))); return; }
      Object.assign(st.form, {
        title: l.title === 'Untitled draft' ? '' : l.title, category: l.category, subtype: l.subtype || '', description: l.description || '',
        condition: l.condition || '', quantity: l.quantity ? String(l.quantity) : '', unit: l.unit || '', weight: l.weight_lbs ? String(l.weight_lbs) : '',
        warm_material: l.warm_material || '', price: l.price !== null && l.price !== undefined && l.price !== 0 ? String(l.price) : '', free: l.price === 0,
        pickup: l.pickup_from ? String(l.pickup_from).slice(0, 10) : '',
      });
      st.paths = (l.photos || []).map((p) => p.storage_path);
      st.uploaded = st.paths.length > 0;
      if (st.paths.length) { try { st.existingUrls = (await photoUrls(st.paths)).filter((u) => u.url); } catch { st.existingUrls = []; } }
      st.step = 'details';
    }
  } catch (err) {
    clear(root);
    root.append(h('div', { class: 'mk-page' }, isOfflineError(err)
      ? offlineState({ title: 'You’re offline', body: COPY.offline, onRetry: () => location.reload() })
      : errorState({ title: 'This page didn’t load', body: dataErrorMessage(err, 'listing'), onRetry: () => location.reload() })));
    return;
  }

  const wrap = h('div', { class: 'mk-page stack' });
  function go(step) { st.step = step; st.notice = null; paint(); }

  function paint() {
    if (!alive) return;
    clear(root);
    clear(wrap);
    root.append(wrap);
    const n = ORDER.indexOf(st.step) + 1;
    const titleText = TITLES[st.step] || 'Your listing';
    setTitle(titleText);
    if (n > 0) wrap.append(h('p', { class: 'text-secondary mk-step' }, `Step ${n} of 5`));
    const h1 = h('h1', { tabindex: '-1' }, st.step === 'done' ? (st.result === 'published' ? 'Your listing is live' : 'Your listing is in review') : titleText);
    wrap.append(h1);
    if (st.notice) wrap.append(banner(st.notice.message, { tone: st.notice.tone || 'danger', role: st.notice.tone === 'danger' || !st.notice.tone ? 'alert' : 'status' }));
    ({ photos: stepPhotos, identifying: stepIdentifying, details: stepDetails, price: stepPrice, declare: stepDeclare, done: stepDone })[st.step]();
    h1.focus({ preventScroll: false });
  }

  // ---------- 1. photos ----------
  function stepPhotos() {
    wrap.append(h('p', { class: 'text-secondary' }, 'Good light, whole pile in frame. Add up to 3 photos.'));
    const list = h('ul', { class: 'mk-photos' });
    if (st.uploaded) {
      st.existingUrls.forEach((u, i) => list.append(h('li', { class: 'mk-photo' }, h('img', { src: u.url, alt: `Photo ${i + 1} you added` }))));
      if (!st.existingUrls.length) list.append(h('li', null, h('p', { class: 'text-secondary' }, 'Your photos are saved.')));
    } else {
      st.files.forEach((file, i) => {
        const url = URL.createObjectURL(file);
        blobUrls.push(url);
        list.append(h('li', { class: 'mk-photo' },
          h('img', { src: url, alt: `Photo ${i + 1} you added` }),
          h('div', { class: 'mk-photo__actions' },
            button({ label: 'Move up', variant: 'plain', disabled: i === 0, attrs: { 'aria-label': `Move photo ${i + 1} up` }, onClick: () => { [st.files[i - 1], st.files[i]] = [st.files[i], st.files[i - 1]]; paint(); } }),
            button({ label: 'Move down', variant: 'plain', disabled: i === st.files.length - 1, attrs: { 'aria-label': `Move photo ${i + 1} down` }, onClick: () => { [st.files[i + 1], st.files[i]] = [st.files[i], st.files[i + 1]]; paint(); } }),
            button({ label: 'Remove', variant: 'plain', attrs: { 'aria-label': `Remove photo ${i + 1}` }, onClick: () => { st.files.splice(i, 1); paint(); } }))));
      });
    }
    wrap.append(list);
    const err = h('div');
    if (!st.uploaded) {
      const full = st.files.length >= MAX_PHOTOS;
      wrap.append(h('div', { class: 'row' },
        button({ label: 'Take photo', variant: 'secondary', icon: 'info', onClick: async () => { if (full) return; st.files.push(...await pickPhotos({ max: 1, capture: true })); st.files = st.files.slice(0, MAX_PHOTOS); paint(); } }),
        button({ label: 'Choose photos', variant: 'secondary', onClick: async () => { if (full) return; st.files.push(...await pickPhotos({ max: MAX_PHOTOS - st.files.length, capture: false })); st.files = st.files.slice(0, MAX_PHOTOS); paint(); } })));
      if (full) wrap.append(h('p', { class: 'text-footnote text-secondary' }, 'You’ve added 3 photos. Remove one to add another.'));
    }
    const note = field({ id: 'snote', label: 'Anything the AI should know? (optional)', type: 'textarea', value: st.note, hint: 'For example, “offcuts from a roofing job”. Up to 500 characters.', attrs: { maxlength: 500, rows: 2 } });
    if (!st.uploaded) wrap.append(note);
    wrap.append(err);
    const ai = button({ label: 'Identify with AI', full: true, onClick: () => begin(true) });
    const self = button({ label: 'Fill in myself', variant: 'secondary', full: true, onClick: () => begin(false) });
    wrap.append(h('div', { class: 'stack' }, ai, self, h('p', { class: 'text-footnote text-secondary' }, 'The AI only drafts. You check every detail before anything is published.')));

    async function begin(useAi) {
      clear(err);
      st.note = note.value();
      if (!st.uploaded && !st.files.length) { err.append(banner('Add at least one photo first.', { tone: 'danger' })); return; }
      const btn = useAi ? ai : self;
      btn.setLoading(true);
      try {
        if (!st.uploaded) await upload();
      } catch (e) {
        btn.setLoading(false);
        err.append(banner(e?.code === 'upload_failed' ? 'Photo didn’t upload. Try again.' : dataErrorMessage(e, 'listing'), { tone: 'danger' }));
        return;
      }
      btn.setLoading(false);
      if (!alive) return;
      if (useAi && !st.aiDone) go('identifying'); else go('details');
    }
  }

  async function upload() {
    const { uploadListingPhotos } = await import('../lib/photos.js');
    if (!st.listingId) st.listingId = await createDraftListing();
    const { paths } = await uploadListingPhotos({ businessId: st.business.id, listingId: st.listingId, files: st.files });
    st.paths = paths;
    st.uploaded = true;
    try { st.existingUrls = (await photoUrls(paths)).filter((u) => u.url); } catch { st.existingUrls = []; }
  }

  // ---------- 2. identifying ----------
  async function stepIdentifying() {
    wrap.append(h('p', { class: 'text-secondary' }, 'This takes about 5 to 15 seconds.'));
    wrap.append(spinner('Identifying your material…'));
    const skip = button({ label: 'Fill in myself', variant: 'secondary', full: true, onClick: () => { abort?.abort(); } });
    wrap.append(skip);
    abort = new AbortController();
    let result;
    try {
      const { identifyMaterial } = await import('../lib/identify.js');
      result = await identifyMaterial({ listingId: st.listingId, photoPaths: st.paths, note: st.note }, { signal: abort.signal });
    } catch (e) {
      if (!alive) return;
      st.aiDone = true;
      st.notice = e?.name === 'AbortError' ? null : { tone: 'warning', message: 'AI is busy right now. Fill in the details yourself, or try again.' };
      st.step = 'details'; paint(); return;
    }
    if (!alive) return;
    st.aiDone = true;
    const outcome = identifyOutcome(result, { verified: st.business?.verification === 'verified' });
    if (outcome.kind === 'ok') {
      Object.assign(st.form, draftToForm(result.draft));
      st.uncertain = uncertainFormFields(result.draft.uncertain_fields);
      st.questions = result.draft.questions || [];
      st.lowConfidence = Boolean(result.lowConfidence);
      st.hazard = outcome.hazard;
      st.step = 'details';
      paint();
    } else {
      st.step = 'details';
      st.notice = { tone: 'warning', message: outcome.message };
      paint();
    }
  }

  // ---------- 3. details ----------
  function stepDetails() {
    const f = st.form;
    if (st.lowConfidence || st.uncertain.size) wrap.append(banner('Please check these details. The AI isn’t sure about the ones marked below.', { tone: 'warning', role: 'status' }));
    if (st.hazard) wrap.append(banner('A reviewer will check this listing before it goes live.', { tone: 'info', role: 'status' }));
    wrap.append(h('p', { class: 'text-secondary' }, 'Check each detail and change anything that’s wrong.'));
    const refs = {
      title: field({ id: 'ftitle', label: 'Title', value: f.title, required: true, attrs: { maxlength: 120, autocomplete: 'off' } }),
      category: select({ id: 'fcat', label: 'Material', value: f.category, options: CATEGORIES, required: true }),
      subtype: field({ id: 'fsub', label: 'Type or grade', value: f.subtype, hint: 'For example HDPE, or 2x4 offcuts, grade B.', attrs: { maxlength: 60 } }),
      condition: select({ id: 'fcond', label: 'Condition', value: f.condition, options: [{ value: '', label: 'Not sure' }, ...CONDITIONS] }),
      quantity: field({ id: 'fqty', label: 'Quantity', value: f.quantity, required: true, attrs: { inputmode: 'decimal' } }),
      unit: select({ id: 'funit', label: 'Unit', value: f.unit, required: true, options: [{ value: '', label: 'Choose a unit' }, ...UNITS.map((u) => ({ value: u.value, label: u.label }))] }),
      weight: field({ id: 'fw', label: 'Estimated weight in lbs (optional)', value: f.weight, hint: 'Helps the CO2e estimate when the unit isn’t a weight.', attrs: { inputmode: 'decimal' } }),
      description: field({ id: 'fdesc', label: 'Description', type: 'textarea', value: f.description, attrs: { maxlength: 4000 } }),
    };
    if (st.data?.warm) {
      refs.warm_material = select({ id: 'fwarm', label: 'Material for the CO2e estimate', value: f.warm_material, options: [{ value: '', label: 'None' }, ...Object.keys(st.data.warm).map((k) => ({ value: k, label: k }))] });
    }
    const mark = (key) => {
      if (!st.uncertain.has(key) || !refs[key]) return;
      refs[key].classList.add('mk-check');
      refs[key].append(h('p', { class: 'mk-check__note' }, icon('alert'), 'Please check this'));
    };
    Object.keys(refs).forEach(mark);
    const form = h('form', { class: 'stack', novalidate: true },
      refs.title, h('div', { class: 'mk-two' }, refs.category, refs.subtype), refs.condition,
      h('div', { class: 'mk-two' }, refs.quantity, refs.unit), refs.weight, refs.description, refs.warm_material || null);
    wrap.append(form);
    if (st.questions.length) {
      wrap.append(h('section', { 'aria-labelledby': 'aiq' }, h('h2', { id: 'aiq' }, 'Questions from the AI'),
        h('p', { class: 'text-secondary' }, 'Answer these in the description to help buyers.'), h('ul', null, st.questions.map((q) => h('li', null, q)))));
    }
    wrap.append(prohibitedHelp());
    const err = h('div');
    wrap.append(err);
    const save = button({ label: 'Continue', full: true, type: 'submit' });
    wrap.append(save, button({ label: 'Back', variant: 'plain', onClick: () => go('photos') }));
    form.append(h('span'));
    save.addEventListener('click', async (e) => {
      e.preventDefault();
      clear(err);
      const vals = { title: refs.title.value(), category: refs.category.value(), subtype: refs.subtype.value(), condition: refs.condition.value(), quantity: refs.quantity.value(), unit: refs.unit.value(), weight: refs.weight.value(), description: refs.description.value(), warm_material: refs.warm_material?.value() ?? f.warm_material };
      Object.assign(st.form, vals);
      const v = validateListing({ ...vals, free: true, location: 'x' });
      for (const k of ['title', 'category', 'subtype', 'quantity', 'unit', 'weight', 'description']) refs[k].setError?.(v.errors[k] || null);
      const first = ['title', 'category', 'quantity', 'unit', 'weight', 'subtype', 'description'].find((k) => v.errors[k]);
      if (first) { refs[first].input.focus(); return; }
      save.setLoading(true);
      try {
        await updateListing(st.listingId ?? (st.listingId = await createDraftListing()), {
          title: v.values.title, category: v.values.category, subtype: v.values.subtype, description: v.values.description, condition: v.values.condition,
          quantity: v.values.quantity, unit: v.values.unit, weight_lbs: v.values.weight_lbs, warm_material: vals.warm_material || null,
        });
        go('price');
      } catch (e2) { err.append(banner(`${dataErrorMessage(e2, 'listing')}${isOfflineError(e2) ? ' Your details are still here.' : ''}`, { tone: 'danger' })); } finally { save.setLoading(false); }
    });
  }

  function prohibitedHelp() {
    return h('details', { class: 'mk-details' }, h('summary', null, 'What can’t be listed'),
      h('ul', null, PROHIBITED_ITEMS.map((p) => h('li', null, p.title))));
  }

  // ---------- 4. price and pickup ----------
  function stepPrice() {
    const f = st.form;
    const unitWord = UNITS.find((u) => u.value === f.unit)?.one || 'unit';
    const price = field({ id: 'fprice', label: `Price per ${unitWord} (USD)`, value: f.price, attrs: { inputmode: 'decimal' }, hint: 'Leave empty if you choose Free.' });
    const free = h('input', { type: 'checkbox', id: 'ffree', class: 'mk-checkbox' });
    free.checked = f.free;
    const freeRow = h('label', { class: 'mk-checkrow', for: 'ffree' }, free, h('span', null, 'Free (no charge)'));
    const pickup = field({ id: 'fpick', label: 'Ready for pickup from (optional)', type: 'date', value: f.pickup });
    const loc = field({ id: 'floc', label: 'Pickup city or ZIP', value: f.location, required: true, hint: 'Buyers see the city, never your street address.', attrs: { autocomplete: 'postal-code' } });
    const slot = h('section', { class: 'stack', 'aria-labelledby': 'impact-h' }, h('h2', { id: 'impact-h' }, 'Price and impact'));
    const sync = () => { price.input.disabled = free.checked; };
    free.addEventListener('change', sync); sync();

    let timer;
    const drawInsight = async () => {
      if (!st.data) { clear(slot); slot.append(h('h2', { id: 'impact-h' }, 'Price and impact'), h('p', { class: 'text-secondary' }, 'Price and CO2e details aren’t available right now.')); return; }
      if (st.comparables === null) { try { st.comparables = await searchListings({ category: st.form.category, limit: 100 }); } catch { st.comparables = []; } }
      if (!alive || st.step !== 'price') return;
      const p = free.checked ? 0 : parseNumber(price.value());
      const q = parseNumber(st.form.quantity);
      const like = { category: st.form.category, subtype: st.form.subtype, price: Number.isFinite(p) ? p : null, quantity: q, unit: st.form.unit, weight_lbs: parseNumber(st.form.weight), warm_material: st.form.warm_material || null, lat: st.business?.lat, lon: st.business?.lon };
      let ins = null; let tons = null;
      try { ins = priceInsight(like, { ...st.data, comparables: st.comparables }); } catch { ins = null; }
      try { tons = co2eAvoided(like, st.data.warm); } catch { tons = null; }
      clear(slot);
      slot.append(h('h2', { id: 'impact-h' }, 'Price and impact'), insightBlock(ins, { asOf: st.data.asOf }), co2eBlock(tons));
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(drawInsight, 400); };
    price.input.addEventListener('input', later); free.addEventListener('change', later);
    drawInsight();

    const form = h('form', { class: 'stack', novalidate: true }, price, freeRow, pickup, loc);
    wrap.append(form, slot);
    const err = h('div');
    const next = button({ label: 'Continue', full: true, type: 'submit' });
    wrap.append(err, next, button({ label: 'Back', variant: 'plain', onClick: () => go('details') }));
    next.addEventListener('click', async (e) => {
      e.preventDefault();
      clear(err);
      Object.assign(st.form, { price: price.value(), free: free.checked, pickup: pickup.value(), location: loc.value() });
      const v = validateListing({ ...st.form }, {});
      price.setError(v.errors.price || null); loc.setError(v.errors.location || null);
      if (v.errors.price) { price.input.focus(); return; }
      if (v.errors.location) { loc.input.focus(); return; }
      next.setLoading(true);
      try {
        st.coords = await locate(st.form.location);
        if (!st.coords) { loc.setError('We couldn’t find that city or ZIP.'); loc.input.focus(); return; }
        go('declare');
      } catch (e2) {
        loc.setError(e2?.message === 'sign_in_required' ? 'Sign in again to look up a new place.' : isOfflineError(e2) ? COPY.offline : 'We couldn’t look that up right now. Try again.');
        loc.input.focus();
      } finally { next.setLoading(false); }
    });
    return () => clearTimeout(timer);
  }

  async function locate(text) {
    const b = st.business;
    const same = [b?.zip, b?.city].filter(Boolean).some((x) => String(x).toLowerCase() === text.trim().toLowerCase());
    if (same && Number.isFinite(b.lat) && Number.isFinite(b.lon)) return { lat: b.lat, lon: b.lon };
    const norm = normalizePlace(text);
    if (!norm) return null;
    const { resolvePlace } = await import('../lib/geocode.js');
    const p = await resolvePlace(norm);
    return p ? { lat: p.lat, lon: p.lon, fromLookup: same } : null;
  }

  // ---------- 5. declare and publish ----------
  function stepDeclare() {
    const f = st.form;
    const v = validateListing({ ...f }, {});
    wrap.append(listGroup([
      listRow({ title: f.title || 'Untitled', subtitle: `${qty(v.values.quantity, f.unit)} · ${money(v.values.price, v.values.price_unit)}`, trailing: st.form.location }),
    ], { label: 'Your listing' }));
    const review = st.hazard || listingNeedsReview({ category: f.category, title: f.title, subtype: f.subtype, description: f.description });
    if (review) wrap.append(banner(REVIEW_NOTICE, { tone: 'info', role: 'status' }));
    const box = h('input', { type: 'checkbox', id: 'fdecl', class: 'mk-checkbox', required: true, 'aria-required': 'true' });
    const errSlot = h('div');
    wrap.append(h('div', { class: 'mk-declare' }, h('label', { class: 'mk-checkrow', for: 'fdecl' }, box, h('span', null, DECLARATION_TEXT)), errSlot));
    wrap.append(prohibitedHelp());
    wrap.append(h('p', { class: 'text-footnote' }, h('a', { href: '/policy' }, 'Listing policy')));
    const err = h('div');
    const pub = button({ label: 'Publish listing', full: true, onClick: publish });
    wrap.append(err, pub, button({ label: 'Back', variant: 'plain', onClick: () => go('price') }));

    async function publish() {
      clear(err); clear(errSlot);
      box.removeAttribute('aria-invalid');
      if (!box.checked) {
        errSlot.append(h('p', { class: 'field__error', role: 'alert' }, icon('alert'), h('span', null, 'Tick this box to confirm before you publish.')));
        box.setAttribute('aria-invalid', 'true'); box.focus(); return;
      }
      if (!st.paths.length) { err.append(banner('Add at least one photo before you publish.', { tone: 'danger' })); return; }
      const all = validateListing({ ...f, declared: true }, { publish: true });
      if (!all.ok) { err.append(banner('Some details need another look. Go back and check them.', { tone: 'danger' })); return; }
      pub.setLoading(true);
      try {
        const expires = new Date(Date.now() + 90 * 86400000).toISOString();
        await updateListing(st.listingId, {
          price: all.values.price, price_unit: all.values.price_unit, pickup_from: f.pickup || null,
          lat: st.coords?.lat ?? null, lon: st.coords?.lon ?? null, expires_at: expires, not_hazardous_declared: true,
        });
        st.result = await publishListing(st.listingId, { notHazardousDeclared: true });
        if (st.coords && st.business && !Number.isFinite(st.business.lat)) { try { await updateMyBusiness({ lat: st.coords.lat, lon: st.coords.lon }); } catch { /* optional */ } }
        go('done');
      } catch (e) {
        err.append(banner(`${dataErrorMessage(e, 'publish')}${isOfflineError(e) ? ' Your details are still here.' : ''}`, { tone: 'danger' }));
        if (e?.code === '54000') err.append(button({ label: 'My listings', href: '/my-listings', variant: 'secondary' }));
      } finally { pub.setLoading(false); }
    }
  }

  // ---------- done ----------
  function stepDone() {
    if (st.result === 'published') {
      wrap.append(h('p', null, 'Your listing is live. We’ll show new messages in the Messages tab.'));
      wrap.append(button({ label: 'View listing', href: `/listing/${st.listingId}`, full: true }));
    } else {
      wrap.append(h('p', null, REVIEW_NOTICE));
      wrap.append(button({ label: 'See my listings', href: '/my-listings', full: true }));
    }
    wrap.append(button({ label: 'List another material', href: '/sell', variant: 'secondary', full: true, onClick: (e) => { e.preventDefault(); location.assign('/sell'); } }));
  }

  paint();
  return () => { alive = false; abort?.abort(); blobUrls.forEach((u) => URL.revokeObjectURL(u)); };
}
