// Browser libs public/js/lib/photos.js and identify.js, with Supabase and /api faked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fitWithin, photoPath, uploadListingPhotos, MAX_EDGE } from '../../public/js/lib/photos.js';
import { identifyMaterial, isDraftResponse, MESSAGES } from '../../public/js/lib/identify.js';
import { pathsAllowed } from '../../netlify/functions/identify-material.mjs';

const BIZ = '11111111-1111-4111-8111-111111111111';
const LISTING = '33333333-3333-4333-8333-333333333333';

test('fitWithin: long edge 1568, aspect kept, never upscaled', () => {
  assert.equal(MAX_EDGE, 1568);
  assert.deepEqual(fitWithin(4032, 3024), { width: 1568, height: 1176 });
  assert.deepEqual(fitWithin(3024, 4032), { width: 1176, height: 1568 });
  assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
  assert.throws(() => fitWithin(0, 10));
});

test('photoPath matches the function path check', () => {
  const p = photoPath(BIZ, LISTING);
  assert.match(p, new RegExp(`^${BIZ}/${LISTING}/[0-9a-f-]{36}\\.jpg$`));
  assert.equal(pathsAllowed([p], BIZ, LISTING), true);
  assert.notEqual(photoPath(BIZ, LISTING), p, 'a new name every time (upsert: false)');
});

test('uploadListingPhotos: resizes, uploads with upsert false, records rows, max 3', async () => {
  const uploads = [];
  const rows = [];
  const deps = {
    resize: async (f) => new Blob([`jpeg:${f}`], { type: 'image/jpeg' }),
    getClient: () => ({ storage: { from: (b) => ({ upload: async (path, blob, opts) => { uploads.push({ b, path, opts, type: blob.type }); return { error: null }; } }) } }),
    addPhotoRows: async (id, paths) => rows.push({ id, paths }),
  };
  const { paths } = await uploadListingPhotos({ businessId: BIZ, listingId: LISTING, files: ['a', 'b', 'c', 'd'] }, deps);
  assert.equal(paths.length, 3);
  assert.ok(uploads.every((u) => u.b === 'listing-photos' && u.opts.upsert === false && u.opts.contentType === 'image/jpeg'));
  assert.deepEqual(rows, [{ id: LISTING, paths }]);
});

test('uploadListingPhotos: a failed upload throws upload_failed and records nothing', async () => {
  let recorded = false;
  const deps = {
    resize: async () => new Blob(['x'], { type: 'image/jpeg' }),
    getClient: () => ({ storage: { from: () => ({ upload: async () => ({ error: { message: 'policy' } }) }) } }),
    addPhotoRows: async () => { recorded = true; },
  };
  await assert.rejects(uploadListingPhotos({ businessId: BIZ, listingId: LISTING, files: ['a'] }, deps), { code: 'upload_failed' });
  assert.equal(recorded, false);
});

const draftBody = {
  draft: { title: 'T', category: 'wood', subtype: '', description: '', condition: 'used_good', estimated_quantity: 1, quantity_unit: 'pallets', estimated_weight_lbs: 1, hazard_flag: false, warm_material: 'none', questions: [], uncertain_fields: [] },
  status: 'draft', lowConfidence: false,
};
const apiErr = (status, body = null, code) => Object.assign(new Error('x'), { status, body, code: code ?? body?.error });

test('identifyMaterial: ok, and sends the contract body', async () => {
  let sent;
  const r = await identifyMaterial({ listingId: LISTING, photoPaths: ['p'], note: 'n' }, { apiFetch: async (path, opts) => { sent = { path, opts }; return { ...draftBody, status: 'pending_review' }; } });
  assert.equal(sent.path, '/api/identify-material');
  assert.deepEqual(sent.opts.body, { listing_id: LISTING, photo_paths: ['p'], note: 'n' });
  assert.deepEqual([r.status, r.reviewStatus, r.lowConfidence], ['ok', 'pending_review', false]);
});

test('identifyMaterial: 429, 503, offline, 403 and a malformed 200 map to statuses', async () => {
  const run = (thrown, ret) => identifyMaterial({ listingId: LISTING, photoPaths: ['p'] }, { apiFetch: async () => { if (thrown) throw thrown; return ret; } });
  const rl = await run(apiErr(429, { error: 'rate_limited', resets_at: '2026-12-15T00:00:00.000Z' }));
  assert.deepEqual([rl.status, rl.resetsAt, rl.message], ['rate_limited', '2026-12-15T00:00:00.000Z', MESSAGES.rate_limited]);
  assert.equal((await run(apiErr(503, { error: 'ai_unavailable' }))).status, 'unavailable');
  assert.deepEqual(await run(apiErr(0, null, 'offline')), { status: 'unavailable', message: MESSAGES.offline });
  assert.deepEqual(await run(apiErr(403, { error: 'forbidden', message: 'Those photos are not in this listing.' })), { status: 'error', message: 'Those photos are not in this listing.' });
  assert.deepEqual(await run(null, { draft: {} }), { status: 'error', message: MESSAGES.error });
  assert.equal(isDraftResponse(draftBody), true);
});
