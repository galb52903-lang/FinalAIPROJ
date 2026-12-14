// Camera capture (Nico). A hidden file input opens the rear camera on phones and a normal file
// picker elsewhere (MDN: the capture attribute). Resizing happens in lib/photos.js (Iris).
//
// Call it from a click handler (browsers block pickers otherwise).
// capture = true: phones open the camera for ONE photo (browsers ignore `multiple` with capture),
//   so call it again for the next photo.
// capture = false: the picker (library, files) with several selections allowed.
// Resolves with [] when the user cancels. On very old browsers that fire no cancel event the
// promise stays pending, so never block the UI on it.
export function filterImages(files, max) {
  return Array.from(files || []).filter((f) => f && /^image\//.test(f.type || '')).slice(0, Math.max(1, max));
}

export function pickPhotos({ max = 3, capture = true } = {}) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (capture) input.setAttribute('capture', 'environment');
    input.multiple = !capture && max > 1;
    input.hidden = true;
    input.setAttribute('aria-hidden', 'true');
    input.tabIndex = -1;
    const done = (files) => { input.remove(); resolve(files); };
    input.addEventListener('change', () => done(filterImages(input.files, max)), { once: true });
    input.addEventListener('cancel', () => done([]), { once: true });
    document.body.append(input);   // iOS Safari is more reliable with the input in the document
    input.click();
  });
}
