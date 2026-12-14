import test from 'node:test';
import assert from 'node:assert/strict';
import { isIos, shouldShowIosHint } from '../../public/js/lib/install.js';
import { filterImages } from '../../public/js/lib/camera.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';

test('iOS detection, including iPadOS that poses as a Mac', () => {
  assert.equal(isIos(IPHONE, 5), true);
  assert.equal(isIos(MAC, 5), true);
  assert.equal(isIos(MAC, 0), false);
  assert.equal(isIos(ANDROID, 5), false);
});

test('the iPhone hint shows once, and never inside the installed app', () => {
  assert.equal(shouldShowIosHint({ ios: true, standalone: false, dismissed: false }), true);
  assert.equal(shouldShowIosHint({ ios: true, standalone: true, dismissed: false }), false);
  assert.equal(shouldShowIosHint({ ios: true, standalone: false, dismissed: true }), false);
  assert.equal(shouldShowIosHint({ ios: false, standalone: false, dismissed: false }), false);
});

test('camera keeps only images, up to max', () => {
  const f = (type) => ({ type });
  const out = filterImages([f('image/jpeg'), f('application/pdf'), f('image/png'), f('image/heic'), f('image/webp')], 3);
  assert.equal(out.length, 3);
  assert.ok(out.every((x) => x.type.startsWith('image/')));
  assert.deepEqual(filterImages(null, 3), []);
  assert.equal(filterImages([f('image/png'), f('image/png')], 0).length, 1);
});
