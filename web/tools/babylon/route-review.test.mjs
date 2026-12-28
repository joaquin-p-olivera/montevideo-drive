import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareRoutes, driveReview, reviewButton } from '../../src/babylon/route-review.js';

function harness(t, cap) {
  const previous = { window: globalThis.window, document: globalThis.document };
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  t.after(() => {
    for (const [key, value] of Object.entries(previous))
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
  });
  const cpu = [],
    capture = [];
  const sim = {
    engine: {
      gpu: (on) => {
        capture.push(on);
        return null;
      },
      calls: () => 44,
      present() {},
      draw() {},
      setPose() {},
    },
    reset() {},
    ready() {},
    drive: { pose: () => ({}) },
    explore: { state: () => ({ mode: 'drive' }) },
    step(dt, keys) {
      assert.equal(dt, 1 / 60);
      cpu.push([...keys][0]);
    },
    stats: () => ({ residentBytes: cpu.length === 60 ? 999 : 80 }),
  };
  return { sim, settings: { session: { cap, level: 2 } }, cpu, capture };
}

for (const cap of [30, 60])
  test('Rivera review completes the same manoeuvre at ' + cap + ' fps despite a hitch', async (t) => {
    const { sim, settings, cpu, capture } = harness(t, cap);
    sim.engine.frameWork = () => ({ uploadedTiles: cpu.length, evictedTiles: 0, queuedUploads: 2 });
    let now = 0;
    const report = await driveReview(sim, settings, 520, () => (now += cpu.length === 60 ? 150 : 1000 / cap));
    assert.equal(cpu.length, 520);
    assert.equal(cpu.slice(104, 188).filter((k) => k === 'KeyD').length, 84);
    assert.equal(cpu.filter((k) => k === 'KeyW').length, 436);
    assert.equal(report.frameMs.count, (520 * cap) / 60);
    assert.equal(report.overBudget, 1);
    assert.equal(report.slowFrames.length, 1);
    assert.equal(report.slowFrames[0].queuedUploads, 2);
    assert.ok(report.slowFrames[0].simulationMs >= 0);
    assert.equal(report.gpuMs, null);
    assert.equal(report.sampledPeak.residentSectorBytes, 999);
    assert.deepEqual(capture, [true, false]);
  });
test('Interruption rejects the sample and releases GPU queries', async (t) => {
  const { sim, settings, capture } = harness(t, 30);
  await assert.rejects(
    driveReview(sim, settings, 6, () => {
      globalThis.window.dispatchEvent(new Event('resize'));
      return 0;
    }),
    /Interrupted/
  );
  assert.deepEqual(capture, [true, false]);
});

test('paired Rivera reports preserve order and reject incomplete or mismatched runs', () => {
  const snapshot = (riveraTrial) => ({
    width: 1920,
    height: 1080,
    webgpu: true,
    level: 2,
    cars: 100,
    people: 200,
    cap: 30,
    graphics: { riveraTrial, vehicle: 'gt', wet: true },
  });
  const report = (studio) => ({
    route: 'rivera',
    ticks: 520,
    initial: snapshot(studio),
    final: snapshot(studio),
  });
  const a = report(false),
    b = report(true);
  assert.deepEqual(compareRoutes(b, a), { version: 1, first: 'studio', baseline: a, studio: b });
  assert.equal(compareRoutes(a, b).first, 'baseline');
  assert.throws(() => compareRoutes(a, report(false)), /both visual profiles/);
  assert.throws(() => compareRoutes(a, { ...b, ticks: 200 }), /Incomplete/);
  b.final.graphics.wet = false;
  assert.throws(() => compareRoutes(a, b), /wet/);
  b.final = snapshot(true);
  for (const key of ['width', 'height', 'webgpu', 'level', 'cars', 'people', 'cap']) {
    assert.throws(() => compareRoutes(a, { ...b, final: { ...b.final, [key]: 0 } }), new RegExp(key));
  }
});

test('one click runs two sessions and consumes the temporary report once', async (t) => {
  const { sim, settings } = harness(t, 30);
  const mock = (name, value) => {
    const restore = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (restore) Object.defineProperty(globalThis, name, restore);
      else delete globalThis[name];
    });
  };
  let now = 0;
  mock('requestAnimationFrame', (fn) => fn((now += 1000 / 30)));
  const map = new Map();
  mock('sessionStorage', {
    setItem: (k, v) => map.set(k, v),
    getItem: (k) => map.get(k),
    removeItem: (k) => map.delete(k),
  });
  const page = {
    href: 'https://example.org/play.html?test=1&route=rivera&pair=1',
    replace(url) {
      page.href = url.href;
    },
  };
  mock('location', page);
  mock('history', { replaceState: (_, unused, url) => page.replace(url) });
  const elements = { start: { after() {} }, status: {}, loading: { style: {} }, download: { style: {} } };
  globalThis.document.getElementById = (id) => elements[id];
  settings.riveraTrial = false;
  reviewButton(sim, settings);
  await elements.start.onclick();
  assert.equal(map.size, 1);
  assert.match(page.href, /rivera=studio/);
  assert.match(page.href, /resumePair=1/);
  settings.riveraTrial = true;
  reviewButton(sim, settings);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(map.size, 0);
  assert.doesNotMatch(page.href, /resumePair/);
  assert.equal(elements.download.download, 'rivera-comparacion.json');
  const data = await (await fetch(elements.download.href)).json();
  URL.revokeObjectURL(elements.download.href);
  assert.equal(data.first, 'baseline');
  assert.equal(data.studio.ticks, 520);
  assert.equal(data.baseline.frameMs.count, 260);
  page.href = 'https://example.org/play.html?test=1&route=rivera&pair=temporal';
  Object.assign(settings, { stablePlay: true, riveraTrial: false, temporal: false });
  sim.stats = () => ({ webgpu: true, motionAA: !!sim.engine.motionAA });
  reviewButton(sim, settings);
  await elements.start.onclick();
  assert.match(page.href, /temporal=1/);
  assert.doesNotMatch(page.href, /rivera=studio/);
  settings.temporal = sim.engine.motionAA = true;
  reviewButton(sim, settings);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(map.size, 0);
  const result = await (await fetch(elements.download.href)).json();
  URL.revokeObjectURL(elements.download.href);
  assert.deepEqual(result.profiles, ['base', 'temporal']);
  assert.equal(compareRoutes(result.studio, result.baseline, true).first, 'studio');
  page.href = 'https://example.org/play.html?test=1&route=rivera&pair=edges';
  Object.assign(settings, { edgeStudy: false, cubic: false });
  reviewButton(sim, settings);
  await elements.start.onclick();
  assert.match(page.href, /edges=integral/);
  assert.doesNotMatch(page.href, /temporal=0/);
  settings.edgeStudy = settings.cubic = true;
  reviewButton(sim, settings);
  await new Promise((resolve) => setImmediate(resolve));
  const pair = await (await fetch(elements.download.href)).json();
  URL.revokeObjectURL(elements.download.href);
  assert.deepEqual(pair.profiles, ['normal', 'integral']);
  assert.equal(compareRoutes(pair.studio, pair.baseline, 'edges').first, 'studio');
  assert.match(elements.status.textContent, /Bordes/);
  pair.baseline.final.motionAA = false;
  assert.throws(() => compareRoutes(pair.studio, pair.baseline, 'edges'), /unavailable/);
  pair.baseline.final.motionAA = true;
  pair.studio.initial.graphics.cubic = false;
  assert.throws(() => compareRoutes(pair.studio, pair.baseline, 'edges'), /unavailable/);
  result.studio.final.motionAA = false;
  assert.throws(() => compareRoutes(result.baseline, result.studio, true), /unavailable/);
});

test('the whole block requires both shop and lighting changes on the candidate only', () => {
  const run = (enabled) => {
    const snapshot = () => ({
      graphics: { riveraBlock: enabled, frontage: enabled, riveraTrial: enabled, wet: false },
    });
    return { route: 'rivera', ticks: 520, initial: snapshot(), final: snapshot() };
  };
  const a = run(false),
    b = run(true);
  assert.equal(compareRoutes(a, b).studio, b);
  assert.equal(compareRoutes(b, a).baseline, a);
  b.final.graphics.frontage = false;
  assert.throws(() => compareRoutes(a, b), /Incomplete block/);
});

test('district comparison keeps the entire prior block active in either order', () => {
  const run = (districtStudy) => {
    const snapshot = () => ({
      districtReady: districtStudy,
      graphics: { riveraBlock: true, riveraTrial: true, frontage: true, districtStudy },
    });
    return { route: 'rivera', ticks: 520, initial: snapshot(), final: snapshot() };
  };
  const prior = run(false),
    candidate = run(true);
  assert.equal(compareRoutes(prior, candidate).baseline, prior);
  assert.equal(compareRoutes(candidate, prior).studio, candidate);
  assert.throws(() => compareRoutes(candidate, candidate), /profiles/);
  candidate.final.districtReady = false;
  assert.throws(() => compareRoutes(prior, candidate), /assets/);
  candidate.final.districtReady = true;
  prior.final.graphics.frontage = false;
  assert.throws(() => compareRoutes(prior, candidate), /profiles/);
});

test('street pair rejects missing District assets on either pass', () => {
  const run = (streetStudy) => {
    const snap = () => ({
      districtReady: true,
      graphics: { riveraBlock: true, riveraTrial: true, frontage: true, districtStudy: true, streetStudy },
    });
    return { route: 'rivera', ticks: 520, initial: snap(), final: snap() };
  };
  const a = run(false),
    b = run(true);
  assert.deepEqual(compareRoutes(b, a).profiles, ['district', 'street']);
  assert.equal(compareRoutes(a, b).baseline, a);
  a.final.districtReady = false;
  assert.throws(() => compareRoutes(a, b), /assets/);
  a.final.districtReady = true;
  b.initial.graphics.districtStudy = false;
  assert.throws(() => compareRoutes(b, a), /profiles/);
});

test('the automatic Volume report verifies the Full HD workload and records streaming samples', async (t) => {
  const { sim, settings } = harness(t, 30);
  Object.assign(settings, { volume: true, districtStudy: true, fixedReview: true });
  const state = {
    width: 1920,
    height: 1080,
    cars: 100,
    people: 200,
    districtReady: true,
    sunMaps: 2,
    sunMapSize: 1536,
    shadowPasses: [
      { total: 12, rejected: 3, skippedIndices: 180 },
      { total: 12, rejected: 0, skippedIndices: 0 },
    ],
    network: { errors: 0, pending: 0 },
    nearbyBodies: { hatch: 1, suv: 2 },
  };
  sim.stats = () => state;
  let now = 0;
  const result = await driveReview(sim, settings, 520, () => (now += 1000 / 30));
  assert.equal(result.samples.length, 19);
  assert.equal(result.samples.at(-1).tick, 520);
  assert.equal(result.samples[0].nearbyBodies.suv, 2);
  assert.equal(result.initial.sunMaps, 2);
  assert.deepEqual(result.samples[0].shadowPasses, state.shadowPasses);
  assert.deepEqual(result.final.shadowPasses, state.shadowPasses);
  assert.equal(result.pacing.longestMissedRun, 0);
  state.width = 1280;
  await assert.rejects(
    driveReview(sim, settings, 520, () => (now += 1000 / 30)),
    /Full HD workload/
  );
});

function sustainedRun(t) {
  const { sim, settings, capture } = harness(t, 30);
  Object.assign(settings, {
    volume: true,
    districtStudy: true,
    showcase: true,
    fixedReview: true,
    endurance: true,
  });
  sim.stats = () => ({
    width: 1920,
    height: 1080,
    cars: 100,
    people: 200,
    webgpu: true,
    sunMaps: 2,
    civilian: {},
    resident: {},
    riveraModels: { activeTrees: 4 },
    districtReady: true,
    network: { errors: 0, pending: 0 },
  });
  return { sim, settings, capture };
}

test('sustained review uses wall time across resets and detects a late slowdown', async (t) => {
  const { sim, settings, capture } = sustainedRun(t);
  let now = 0,
    resets = 0;
  sim.reset = () => resets++;
  const report = await driveReview(sim, settings, 520, () => (now += now < 840000 ? 1000 / 30 : 50));
  assert.ok(report.elapsedMs >= 900000);
  assert.equal(report.minutes.length, 15);
  assert.ok(report.minutes[0].fps > 29.9);
  assert.ok(report.minutes[14].fps < 21);
  assert.equal(report.meetsTarget, false);
  assert.equal(resets, report.lapsStarted);
  assert.ok(resets > 90);
  assert.deepEqual(capture, [true, false]);
});

test('sustained target requires the requested assets and stable delivery', async (t) => {
  const { sim, settings } = sustainedRun(t);
  let now = 0;
  const frame = () => (now += 1000 / 30);
  assert.equal((await driveReview(sim, settings, 520, frame)).meetsTarget, true);
  const stats = sim.stats;
  sim.stats = () => ({ ...stats(), riveraModels: null });
  assert.equal((await driveReview(sim, settings, 520, frame)).meetsTarget, false);
  sim.stats = () => ({ ...stats(), resident: null });
  assert.equal((await driveReview(sim, settings, 520, frame)).meetsTarget, false);
});

test('Escape cancels the sustained run and ends GPU sampling', async (t) => {
  const { sim, settings, capture } = sustainedRun(t);
  await assert.rejects(
    driveReview(sim, settings, 520, () => {
      globalThis.window.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
      return 0;
    }),
    /Interrupted/
  );
  assert.deepEqual(capture, [true, false]);
});
