import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareRuns, validateRun } from '../public/s18-compare.mjs';
import { filmProfile } from '../src/babylon/film.js';
import { driveReview } from '../src/babylon/route-review.js';

// Use the real exporter on a synthetic clock so schema drift breaks CI.
async function report(t, showcase, rate = 30) {
  const before = { window: globalThis.window, document: globalThis.document };
  t.after(() => Object.assign(globalThis, before));
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  const sim = {
    engine: { gpu() {}, calls: () => 44, present() {}, draw() {}, setPose() {} },
    reset() {},
    ready() {},
    drive: { pose: () => ({}) },
    explore: { state: () => ({ mode: 'drive' }) },
    step() {},
    stats: () => ({
      width: 1920,
      height: 1080,
      cars: 100,
      people: 200,
      webgpu: true,
      sunMaps: 2,
      civilian: {},
      resident: {},
      riveraModels: {},
      network: { errors: 0, pending: 0 },
      residentBytes: 1800,
    }),
  };
  const settings = {
    session: { cap: 30, level: 2 },
    fixedReview: true,
    endurance: true,
    film: filmProfile(new URLSearchParams({ rivera: showcase ? 'showcase' : 'volume' })),
    vehicle: 'gt',
    hour: 16,
    cloudy: false,
    wet: false,
    storm: false,
    volume: true,
    architecture: showcase,
    showcase,
    temporal: showcase,
    webgl: false,
    adaptive: false,
  };
  let now = 0;
  return JSON.parse(JSON.stringify(await driveReview(sim, settings, 520, () => (now += 1000 / rate))));
}

test('compares both profiles and same-profile repeats, with signed changes to delivered performance', async (t) => {
  const a = await report(t, false);
  const b = await report(t, true, 25);
  assert.equal(validateRun(a), a);
  assert.equal(validateRun(b).meetsTarget, false);
  assert.match(compareRuns(a, a), /Volume → Volume.*0,00 FPS/);
  assert.match(compareRuns(a, b), /Volume → Showcase.*-5,00 FPS.*\+6,67 ms/);
  assert.match(compareRuns(b, a), /Showcase.*→ Volume.*\+5,00 FPS.*-6,67 ms/);
});

test('rejects incomplete or inconsistent reports, including a stale pass flag', async (t) => {
  const source = await report(t, true);
  for (const corrupt of [
    (r) => r.minutes.pop(),
    (r) => r.minutes[4].fps++,
    (r) => (r.minutes[4].elapsedMs = 1),
    (r) => r.samples.splice(2, 1),
    (r) => r.samples.pop(),
    (r) => r.frameMs.count++,
    (r) => (r.meetsTarget = false),
    (r) => (r.route = 'other'),
    (r) => r.initial.cars--,
    (r) => r.final.people--,
    (r) => (r.initial.width = 1280),
    (r) => (r.final.webgpu = false),
    (r) => (r.initial.graphics.hour = 12),
    (r) => (r.final.graphics.vehicle = 'suv'),
    (r) => (r.initial.graphics.wet = true),
    (r) => (r.initial.graphics.temporal = false),
    (r) => (r.final.level = 1),
  ]) {
    const value = structuredClone(source);
    corrupt(value);
    assert.throws(() => validateRun(value), Error, String(corrupt));
  }
});

test('prevents unpaired settings or loading errors from contaminating comparisons', async (t) => {
  const source = await report(t, true);
  const variant = structuredClone(source);
  for (const frame of [variant.initial, variant.final]) frame.graphics.compactScans = true;
  assert.throws(() => compareRuns(source, variant), /compactScans/);
  const changed = structuredClone(source);
  for (const frame of [changed.initial, changed.final]) frame.graphics.film.glass = false;
  assert.throws(() => compareRuns(source, changed), /glass/);
  const broken = structuredClone(source);
  broken.samples[4].errors = 1;
  broken.meetsTarget = false;
  assert.equal(validateRun(broken), broken);
  assert.throws(() => compareRuns(source, broken), /carga/);
});

test('isolates compact asphalt on two matching Showcase runs only', async (t) => {
  const standard = await report(t, true);
  const compact = structuredClone(standard);
  const volume = await report(t, false);
  for (const end of ['initial', 'final']) {
    standard[end].graphics.compactScans = false;
    volume[end].graphics.compactScans = false;
    compact[end].graphics.compactScans = true;
  }
  assert.match(compareRuns(standard, compact), /Showcase 2K/);
  assert.throws(() => compareRuns(volume, compact), /compactScans/);
  compact.final.graphics.compactScans = false;
  assert.throws(() => validateRun(compact), /compactScans/);
});
