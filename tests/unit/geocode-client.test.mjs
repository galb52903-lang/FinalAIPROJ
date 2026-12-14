import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePlace, currentPosition } from '../../public/js/lib/geocode.js';

const ApiErr = (status) => Object.assign(new Error(`HTTP ${status}`), { status });

test('a cache hit returns the cached place and never calls the API', async () => {
  let called = false;
  const out = await resolvePlace('  33127 ', {
    readCache: async (key) => {
      assert.equal(key, '33127');
      return { lat: 25.801, lon: -80.203, label: 'Miami, FL 33127 (demo)' };
    },
    isSignedIn: async () => true,
    callGeocode: async () => {
      called = true;
    },
  });
  assert.deepEqual(out, { lat: 25.801, lon: -80.203, label: 'Miami, FL 33127 (demo)' });
  assert.equal(called, false);
});

test('a cache miss calls /api/geocode for a signed-in user, with the normalized key', async () => {
  const seen = [];
  const out = await resolvePlace('Fort   Lauderdale', {
    readCache: async () => null,
    isSignedIn: async () => true,
    callGeocode: async (key) => {
      seen.push(key);
      return { query: key, lat: 26.12231, lon: -80.14338, label: 'Fort Lauderdale, Florida', cached: false };
    },
  });
  assert.deepEqual(seen, ['fort lauderdale']);
  assert.deepEqual(out, { lat: 26.12231, lon: -80.14338, label: 'Fort Lauderdale, Florida' });
});

test('a cache miss without a session throws sign_in_required and makes no call', async () => {
  let called = false;
  await assert.rejects(
    resolvePlace('33139', {
      readCache: async () => null,
      isSignedIn: async () => false,
      callGeocode: async () => {
        called = true;
      },
    }),
    (e) => e.message === 'sign_in_required',
  );
  assert.equal(called, false);
});

test('a 404 from the function means no match (null)', async () => {
  const out = await resolvePlace('zzzz', {
    readCache: async () => null,
    isSignedIn: async () => true,
    callGeocode: async () => {
      throw ApiErr(404);
    },
  });
  assert.equal(out, null);
});

test('other errors from the function are rethrown', async () => {
  await assert.rejects(
    resolvePlace('33139', {
      readCache: async () => null,
      isSignedIn: async () => true,
      callGeocode: async () => {
        throw ApiErr(502);
      },
    }),
    (e) => e.status === 502,
  );
});

test('queries shorter than 2 or longer than 100 characters return null without any lookup', async () => {
  const deps = {
    readCache: async () => {
      throw new Error('must not read');
    },
  };
  assert.equal(await resolvePlace(' a ', deps), null);
  assert.equal(await resolvePlace('x'.repeat(101), deps), null);
});

test('a cache hit with no label falls back to the normalized query', async () => {
  const out = await resolvePlace('33010', { readCache: async () => ({ lat: 25.8576, lon: -80.2781, label: null }) });
  assert.equal(out.label, '33010');
});

test('currentPosition returns coordinates from the browser', async () => {
  const geolocation = {
    getCurrentPosition(ok) {
      ok({ coords: { latitude: 25.7, longitude: -80.2 } });
    },
  };
  assert.deepEqual(await currentPosition({ geolocation }), { lat: 25.7, lon: -80.2 });
});

test('currentPosition returns null when the user denies, or there is no geolocation', async () => {
  const denied = {
    getCurrentPosition(_ok, fail) {
      fail({ code: 1 });
    },
  };
  assert.equal(await currentPosition({ geolocation: denied }), null);
  assert.equal(await currentPosition({ geolocation: undefined }), null);
});

test('currentPosition gives up after the timeout', async () => {
  const never = { getCurrentPosition() {} };
  assert.equal(await currentPosition({ geolocation: never, timeoutMs: 20 }), null);
});
