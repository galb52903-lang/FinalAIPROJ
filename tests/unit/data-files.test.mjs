import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const load = async (rel) => JSON.parse(await readFile(new URL(`../../${rel}`, import.meta.url), 'utf8'));

// The 25 materials in Circlo's taxonomy (docs/01-use-case-and-scoring.md) and the WARM names used by listings.
const TAXONOMY_WARM = [
  'Dimensional Lumber', 'Medium-density Fiberboard', 'Wood Flooring', 'Structural Steel', 'Steel Cans', 'Aluminum Ingot',
  'Copper Wire', 'Mixed Metals', 'Corrugated Containers', 'Mixed Paper (general)', 'HDPE', 'LDPE', 'PET', 'PP', 'PVC',
  'Mixed Plastics', 'Concrete', 'Clay Bricks', 'Drywall', 'Asphalt Shingles', 'Fiberglass Insulation', 'Vinyl Flooring',
  'Carpet', 'Glass', 'Tires',
];

test('warm-v16.json has all 25 taxonomy materials, numeric or null factors, and a source and checksum', async () => {
  const warm = await load('data/warm-v16.json');
  assert.match(warm.version, /WARM v16/);
  assert.equal(warm.source, 'https://www.epa.gov/system/files/documents/2023-12/warm_v16.xls');
  assert.match(warm.source_sha256, /^[0-9a-f]{64}$/);
  assert.equal(warm.units, 'MTCO2E per short ton (negative = emissions avoided)');
  assert.deepEqual(Object.keys(warm.factors).sort(), [...TAXONOMY_WARM].sort());
  for (const [name, f] of Object.entries(warm.factors)) {
    for (const path of ['source_reduction', 'recycling', 'landfilling']) {
      assert.ok(f[path] === null || Number.isFinite(f[path]), `${name}.${path}`);
    }
    assert.notEqual(f.landfilling, null, `${name} needs a landfill baseline`);
  }
});

test('warm-v16.json keeps full precision (no rounding)', async () => {
  const warm = await load('data/warm-v16.json');
  assert.equal(warm.factors['Dimensional Lumber'].landfilling, -0.9234079689171634);
  assert.equal(warm.factors['Dimensional Lumber'].source_reduction, -2.1129433194407268);
});

test('the lumber worked example from docs/01 holds: (-0.92 - -2.11) x 2 = 2.38', async () => {
  const warm = await load('data/warm-v16.json');
  const f = warm.factors['Dimensional Lumber'];
  const avoided = (f.landfilling - f.source_reduction) * 2;
  assert.ok(Math.abs(avoided - 2.38) < 0.01, `got ${avoided}`);
});

test('bls-series.json: every series ID is a PPI commodity ID, has a title and a source, and WPU0661 is absent', async () => {
  const bls = await load('data/bls-series.json');
  assert.ok(bls.source.includes('fred.stlouisfed.org'));
  assert.ok(bls.titles_status.length > 0);
  const ids = Object.keys(bls.series);
  assert.ok(ids.length >= 9);
  for (const id of ids) {
    assert.match(id, /^WPU[0-9]{3,8}$/, id);
    assert.ok(bls.series[id].title.startsWith('Producer Price Index by Commodity:'), id);
    assert.match(bls.series[id].title_source, /^https:\/\/fred\.stlouisfed\.org\//, id);
  }
  assert.ok(!ids.includes('WPU0661'));
});

test('bls-series.json: every material maps to a defined series or to null, and every taxonomy material is listed', async () => {
  const bls = await load('data/bls-series.json');
  const warm = await load('data/warm-v16.json');
  assert.deepEqual(Object.keys(bls.materials).sort(), Object.keys(warm.factors).sort());
  for (const [name, m] of Object.entries(bls.materials)) {
    if (m.series_id === null) {
      assert.equal(m.match, null, name);
    } else {
      assert.ok(bls.series[m.series_id], `${name} -> ${m.series_id} is not defined`);
      assert.ok(['close', 'proxy'].includes(m.match), name);
    }
  }
});
