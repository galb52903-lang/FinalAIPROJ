// Listing photos (Iris): resize in the browser, then upload to the private bucket.
// - Long edge at most 1568 px as JPEG (docs/02): about 2,352 image tokens per photo, 0.3 to 1 MB.
// - Re-encoding through a canvas drops EXIF metadata, including GPS location, before anything leaves the phone.
// - Files go to listing-photos/<businessId>/<listingId>/<new uuid>.jpg with upsert: false (storage policy),
//   then rows are added with addPhotoRows. The function /api/identify-material reads them from there.
// Supabase and the data layer are imported lazily so the pure helpers load in node tests.

export const MAX_EDGE = 1568;
export const MAX_PHOTOS = 3;
export const BUCKET = 'listing-photos';

/** Target size that fits within maxEdge, keeping the aspect ratio. Never upscales. */
export function fitWithin(width, height, maxEdge = MAX_EDGE) {
  if (!(width > 0 && height > 0)) throw new Error('bad image size');
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Storage path for one photo. Must match the storage policy and the function's path check. */
export function photoPath(businessId, listingId, id = crypto.randomUUID()) {
  return `${businessId}/${listingId}/${String(id).toLowerCase()}.jpg`;
}

function unsupported() {
  const e = new Error('This photo format can’t be read here. Take the photo again or choose a JPEG.');
  e.code = 'unsupported_image';
  return e;
}

/** Resize and re-encode one image file to a JPEG Blob. */
export async function resizeImage(file, { maxEdge = MAX_EDGE, quality = 0.85 } = {}) {
  let bitmap;
  try {
    // from-image applies the EXIF rotation, so portrait phone photos stay upright.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw unsupported(); // e.g. HEIC in a browser that cannot decode it
  }
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, maxEdge);
    let blob;
    if (typeof OffscreenCanvas === 'function') {
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
      blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    } else {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
      blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    }
    if (!blob || blob.type !== 'image/jpeg') throw unsupported();
    return blob;
  } finally {
    bitmap.close?.();
  }
}

/**
 * Resize and upload up to 3 photos, then record them. Returns { paths }.
 * deps is for tests: { getClient, addPhotoRows, resize }.
 */
export async function uploadListingPhotos({ businessId, listingId, files }, deps = {}) {
  const list = Array.from(files || []).slice(0, MAX_PHOTOS);
  if (!businessId || !listingId || list.length === 0) throw new Error('businessId, listingId and at least one photo are needed');
  const getClient = deps.getClient ?? (await import('../supabase.js')).getClient;
  const addPhotoRows = deps.addPhotoRows ?? (await import('../data/listings.js')).addPhotoRows;
  const resize = deps.resize ?? resizeImage;

  const bucket = getClient().storage.from(BUCKET);
  const paths = [];
  for (const file of list) {
    const blob = await resize(file);
    const path = photoPath(businessId, listingId);
    const { error } = await bucket.upload(path, blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '3600' });
    if (error) {
      const e = new Error('A photo could not be uploaded. Check your connection and try again.');
      e.code = 'upload_failed';
      throw e;
    }
    paths.push(path);
  }
  await addPhotoRows(listingId, paths);
  return { paths };
}
