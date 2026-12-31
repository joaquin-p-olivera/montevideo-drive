import { installBlock } from '../../src/babylon/rivera-block.js';
import { shopMirror, mirrorSamples } from '../../src/babylon/shop-mirror.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Effect, TransformNode, NullEngine, Scene, PBRMaterial, MeshBuilder } from '@babylonjs/core';
import {
  retainStudyEffects,
  studyBindings,
  animatedUVs,
  surfaceSamples,
  prepareInstances,
} from '../../src/babylon/solano-preparation.js';
import { freePlayWatch } from '../../src/babylon/solano-watch.js';
import { recording } from '../../src/babylon/diagnostics.js';
import { preparePlay, prepareSolano } from '../../src/babylon/solano-review.js';

test('Play prepares WebGPU without copying the noon graphics preset or changing the save', () => {
  for (const [url, webgl, expected] of [
    ['', false, true],
    ['hour=22&weather=rain&spatial=0', false, true],
    ['warm=0', false, false],
    ['test=1', false, undefined],
    ['test=1&warm=1', false, true],
    ['test=1&pair=street&warm=1', false, undefined],
    ['renderer=webgl&warm=1', true, undefined],
    ['rivera=volume', false, undefined],
    ['frontage=1', false, undefined],
    ['stability=0&temporal=0&warm=1', false, undefined],
  ]) {
    const params = new URLSearchParams(url);
    const settings = {
      webgl,
      stablePlay: params.get('stability') !== '0',
      hour: 22,
      night: true,
      wet: true,
      temporal: true,
      ao: true,
      adaptive: true,
      session: { cap: 30 },
    };
    const original = structuredClone(settings);
    preparePlay(params, settings);
    prepareSolano(params, settings);
    assert.equal(settings.preparePipelines, expected, url);
    delete settings.preparePipelines;
    assert.deepEqual(settings, original);
  }
});
test('Solano study preparation stays isolated and can be disabled for both halves', () => {
  for (const [url, warm] of [
    ['test=1', undefined],
    ['warm=1', undefined],
    ['test=1&solano=1&manual=1', true],
    ['test=1&pair=solano', true],
    ['test=1&pair=solano&solano=1&warm=0', false],
    ['test=1&pair=solano&warm=0', false],
  ]) {
    const s = { stablePlay: true, session: {} };
    prepareSolano(new URLSearchParams(url), s);
    assert.equal(s.preparePipelines, warm);
  }
});
test('the animated shader uses the texture matrix from time zero without moving the texture', () => {
  const cloud = { uOffset: 0 },
    water = { uOffset: 0 };
  const materials = new Map([
    ['sky', { albedoTexture: cloud }],
    ['sea', { bumpTexture: water }],
  ]);
  animatedUVs(materials, true);
  assert.equal(cloud.optimizeUVAllocation, false);
  assert.equal(water.optimizeUVAllocation, undefined);
  animatedUVs(materials, false);
  assert.deepEqual(water, { uOffset: 0, optimizeUVAllocation: false });
});
test('coastal probes use streamed vertex layouts and cover no pixels', (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const materials = new Map(
    ['promenade', 'sand', 'sea', 'columns'].map((k) => [k, new PBRMaterial(k, scene)])
  );
  const samples = surfaceSamples(scene, materials, { w: 100, h: 100 });
  assert.equal(samples.length, 4);
  for (const mesh of samples) {
    assert.ok(mesh.getVerticesData('position').every((n) => n === 0));
    assert.equal(mesh.isVerticesDataPresent('uv2'), mesh.name === 'promenade');
    assert.equal(mesh.material, materials.get(mesh.name));
    assert.equal(mesh.receiveShadows, true);
    scene.removeMesh(mesh);
    mesh.dispose(false, false);
  }
  assert.equal(scene.meshes.length, 0);
});
test('instance preparation restores visibility even after a failed submission', () => {
  let callback;
  const scene = {
    getTransformNodeByName: () => null,
    onBeforeRenderObservable: {
      add(fn) {
        callback = fn;
        return fn;
      },
      remove(fn) {
        assert.equal(fn, callback);
        callback = null;
      },
    },
    meshes: ['npc-lamp', 'verge-grass', 'npc-lamp', 'npc-body'].map((name, i) => ({
      name,
      enabled: i === 2,
      hasThinInstances: true,
      isEnabled() {
        return this.enabled;
      },
      setEnabled(v) {
        this.enabled = v;
      },
    })),
  };
  const enabled = () => scene.meshes.map((m) => m.enabled);
  const variants = scene.meshes.slice(2);
  variants[0].alwaysSelectAsActiveMesh = true;
  assert.throws(
    () =>
      prepareInstances(
        scene,
        () => {
          callback();
          assert.deepEqual(enabled(), [true, true, true, true]);
          assert.ok(variants.every((m) => m.alwaysSelectAsActiveMesh));
          throw Error('submission');
        },
        true,
        variants
      ),
    /submission/
  );
  assert.deepEqual(enabled(), [false, false, true, false]);
  assert.deepEqual(
    variants.map((m) => m.alwaysSelectAsActiveMesh),
    [true, false]
  );
  assert.equal(callback, null);
});
test('the first submission and its entire stall stay in pipeline diagnostics', () => {
  let pipelines = 2;
  const r = recording({ gpu: () => null, calls: () => 5, frameWork: () => ({ pipelines }) }, 30);
  r.sample(0, 2);
  pipelines = 0;
  const result = r.sample(717, 1, true);
  assert.deepEqual(result.pipelines, { created: 2, frames: [{ frame: 0, count: 2 }] });
  assert.equal(result.slowFrames[0].pipelines, 2);
  assert.equal(result.frameMs.max, 717);
});
test('free play keeps a bounded set of actual gaps, excluding explicit pauses', () => {
  const watch = freePlayWatch(),
    sample = (now) => watch.sample(now, 2, 3, { pipelines: 1 }, { x: 1.4, y: 4.8, mode: 'walk' });
  sample(0);
  sample(13000);
  watch.reset();
  for (let i = 0; i < 40; i++) sample(50000 + i * 200);
  watch.fail('Dibujo', Error('lost'));
  const r = watch.report();
  assert.equal(r.gaps.length, 12);
  assert.equal(r.gaps[0].intervalMs, 13000);
  assert.equal(r.gaps[0].mode, 'walk');
  assert.equal(r.lastFrame.frame, 41);
  assert.equal(r.failure.message, 'lost');
});

test('preparing a mirror does not leave a render target active or sample its own glass', (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const mat = new PBRMaterial('shop-glass', scene);
  const wall = new PBRMaterial('brick', scene);
  const small = MeshBuilder.CreatePlane('small', {}, scene);
  const large = MeshBuilder.CreateBox('large', {}, scene);
  small.material = large.material = wall;
  const glass = MeshBuilder.CreatePlane('shop-glass', {}, scene);
  glass.material = mat;
  const list = [large, small, glass];
  assert.deepEqual(
    mirrorSamples(list).map((m) => m.name),
    ['small', 'shop-glass']
  );
  const mirror = { renderList: list };
  const stats = shopMirror(
    scene,
    { mirror, shopOpenings: [{ position: [-116, 15, -188], angle: 0, width: 5 }] },
    mat,
    () => true
  );
  assert.throws(
    () =>
      stats.prime(() => {
        const target = scene.customRenderTargets.at(-1);
        assert.deepEqual(
          target.renderList.map((m) => m.name),
          ['large', 'small']
        );
        assert.deepEqual(
          target.getCustomRenderList(0, target.renderList).map((m) => m.name),
          ['small']
        );
        throw Error('render failed');
      }),
    /render failed/
  );
  assert.equal(scene.customRenderTargets.length, 0);
  assert.equal(stats(), null);
  assert.deepEqual(
    mirror.renderList.map((m) => m.name),
    ['large', 'small', 'shop-glass']
  );
});

test('effect retention ends with the study device and preserves an existing override', () => {
  const original = Effect.PersistentMode;
  try {
    for (const enabled of [false, true]) {
      Effect.PersistentMode = enabled;
      const engine = new NullEngine();
      retainStudyEffects(engine);
      assert.equal(Effect.PersistentMode, true);
      engine.dispose();
      assert.equal(Effect.PersistentMode, enabled);
    }
  } finally {
    Effect.PersistentMode = original;
  }
});

test('fleet preparation restores nested bus LODs and frustum flags after an exception', (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const bus = new TransformNode('CUTCSA diesel', scene);
  const lod = new TransformNode('Torino 027', scene);
  lod.parent = bus;
  const glass = MeshBuilder.CreatePlane('glass', {}, scene);
  glass.parent = lod;
  const hull = MeshBuilder.CreateBox('bus-body', {}, scene);
  hull.parent = bus;
  hull.alwaysSelectAsActiveMesh = true;
  bus.setEnabled(false);
  lod.setEnabled(false);
  assert.throws(
    () =>
      prepareInstances(scene, () => {
        scene.onBeforeRenderObservable.notifyObservers(scene);
        assert.equal(glass.isEnabled(), true);
        assert.equal(glass.alwaysSelectAsActiveMesh, true);
        throw Error('draw failed');
      }),
    /draw failed/
  );
  assert.equal(bus.isEnabled(false), false);
  assert.equal(lod.isEnabled(false), false);
  assert.equal(glass.isEnabled(false), true);
  assert.equal(glass.alwaysSelectAsActiveMesh, false);
  assert.equal(hull.alwaysSelectAsActiveMesh, true);
});

test('free play includes short hitches, cache activity and adjacent workloads across modes', () => {
  const watch = freePlayWatch();
  function add(now, n, mode = 'walk') {
    watch.sample(
      now,
      1,
      4,
      { uploadedTiles: n, evictedTiles: n * 2, streamMs: n * 3, uploadMs: n / 2, pipelines: n === 1 ? 3 : 0 },
      { mode, x: 3, y: 5 },
      now + 2
    );
  }
  add(0, 0);
  add(50, 1);
  add(150, 3, 'drive');
  watch.reset();
  add(10000, 6);
  add(10050, 8);
  const report = watch.report();
  assert.equal(report.elapsedMs, 200);
  assert.equal(report.intervals, 3);
  assert.equal(report.fps, 15);
  assert.equal(report.over50, 1);
  assert.equal(report.over100, 0);
  assert.equal(report.worst.frame, 1);
  assert.equal(report.worst.next.mode, 'drive');
  assert.equal(report.worst.next.callbackDelayMs, 2);
  assert.equal(report.worst.next.uploads, 2);
  assert.equal(report.worst.next.evictions, 4);
  assert.equal(report.worst.next.uploadMs, 1);
  assert.equal(report.worst.next.streamMs, 6);
  assert.equal(report.pipelines.created, 3);
  assert.equal(report.pipelines.examples[0].frame, 1);
  assert.deepEqual(report.gaps, []);
});

test('the study drops stale binding lookups only after reaching its frame boundary budget', () => {
  const cache = {
    NumBindGroupsCreatedTotal: 8191,
    ResetCache() {
      this.NumBindGroupsCreatedTotal = 0;
    },
  };
  const bindings = studyBindings(cache);
  bindings.afterFrame();
  assert.deepEqual(bindings.stats(), { bindGroupCreationsSinceReset: 8191, bindGroupResets: 0 });
  cache.NumBindGroupsCreatedTotal++;
  bindings.afterFrame();
  bindings.afterFrame();
  assert.deepEqual(bindings.stats(), { bindGroupCreationsSinceReset: 0, bindGroupResets: 1 });
  cache.NumBindGroupsCreatedTotal = 8600;
  bindings.afterFrame();
  assert.equal(bindings.stats().bindGroupResets, 2);
});

test('free-play memory samples stay bounded, keep the initial value and exclude pauses', () => {
  const watch = freePlayWatch();
  const sample = (now, n) =>
    watch.sample(
      now,
      1,
      1,
      {
        residentBytes: n * 100,
        meshes: 50,
        geometries: 40,
        textures: 20,
        residentTiles: 5,
        uploadedTiles: n + 5,
        evictedTiles: n,
        bindGroupResets: n,
        bindGroupCreationsSinceReset: 123,
      },
      { mode: 'walk', x: 1, y: 2 }
    );
  sample(0, 0);
  sample(5000, 1);
  watch.reset();
  sample(80000, 2);
  assert.equal(watch.report().memory.length, 1);
  for (let i = 1; i <= 200; i++) sample(75000 + i * 10000, i);
  const { memory } = watch.report();
  assert.equal(memory.length, 181);
  assert.equal(memory[0].elapsedMs, 0);
  assert.equal(memory[1].elapsedMs, 210000);
  assert.equal(memory.at(-1).residentSectorBytes, 20000);
  assert.equal(memory.at(-1).meshes, 50);
  assert.equal(memory.at(-1).geometries, 40);
  assert.equal(memory.at(-1).textures, 20);
  assert.equal(memory.at(-1).residentTiles, 5);
  assert.equal(memory.at(-1).bindGroupResets, 200);
  assert.equal(memory.at(-1).evictedTiles, 200);
});

test('WebGPU Play warms street fixtures without turning them on during the day', (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const lamp = MeshBuilder.CreateBox('Luminaires', {}, scene);
  for (const active of [true, false]) {
    for (const warmLights of [true, false]) {
      lamp.setEnabled(active);
      prepareInstances(
        scene,
        () => {
          scene.onBeforeRenderObservable.notifyObservers(scene);
          assert.equal(lamp.isEnabled(), active || warmLights);
        },
        warmLights
      );
      assert.equal(lamp.isEnabled(), active);
    }
  }
});

test('gaps include lighting and weather on both sides of the stall', () => {
  const watch = freePlayWatch();
  const state = { mode: 'drive', x: 0, y: 0 };
  watch.sample(0, 0, 1, { hour: 12, weather: 'clear' }, state);
  watch.sample(200, 0, 1, { hour: 22, weather: 'rain' }, state);
  const { worst, over100 } = watch.report();
  assert.equal(over100, 1);
  assert.equal(worst.hour, 12);
  assert.equal(worst.next.hour, 22);
  assert.equal(worst.weather, 'clear');
  assert.equal(worst.next.weather, 'rain');
});

test('drone return diagnostics keep both frame intervals and ignore menu pauses', () => {
  const watch = freePlayWatch();
  const sample = (n, mode) =>
    watch.sample(
      n * 33,
      1,
      2,
      {
        landingBytes: mode === 'drone' ? 4200 : 0,
        reused: 17,
        uploadedTiles: 2 * n,
        evictedTiles: n,
        streamMs: n * 3,
      },
      { x: 0, y: 0, mode }
    );
  sample(0, 'drone');
  watch.reset();
  sample(1, 'drive');
  assert.equal(watch.report().droneReturns.length, 0);
  for (let i = 0; i < 20; i++) {
    sample(2 + i * 3, 'drone');
    sample(3 + i * 3, 'drive');
    sample(4 + i * 3, 'drive');
  }
  const { droneReturns } = watch.report();
  assert.equal(droneReturns.length, 12);
  assert.deepEqual(droneReturns.at(-1), {
    frame: 60,
    mode: 'drive',
    beforeMs: 33,
    afterMs: 33,
    reservedBytes: 4200,
    reused: 17,
    uploads: 2,
    evictions: 1,
    streamMs: 3,
    uploadMs: null,
  });
});

test('large streaming changes keep the twelve costliest samples, excluding pauses', () => {
  const watch = freePlayWatch();
  const sample = (i) =>
    watch.sample(
      i * 33,
      1,
      2,
      { streamMs: i * i, uploadedTiles: 40 * i, queuedReleases: i },
      { x: i * 20, y: 0, mode: 'drive' }
    );
  for (let i = 0; i <= 14; i++) sample(i);
  watch.reset();
  sample(100);
  const { bursts } = watch.report();
  assert.equal(bursts.length, 12);
  assert.deepEqual(
    bursts.map((b) => b.frame),
    Array.from({ length: 12 }, (_, i) => 14 - i)
  );
  assert.equal(bursts[0].intervalMs, 33);
  assert.equal(bursts[0].distance, 20);
  assert.equal(bursts[0].queuedReleases, 14);
});

test('repacked sites have zero world motion before their first draw on every tier', async (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const sites = [0, 30].map((x) => ({
    family: 'bins',
    model: 'marked',
    x,
    y: 0,
    z: 15,
    yaw: 0,
    scale: [1, 1, 1],
  }));
  const meshes = [];
  const load = async () => {
    const mesh = MeshBuilder.CreateBox('bin', {}, scene);
    mesh.material = new PBRMaterial('Shell', scene);
    meshes.push(mesh);
    return { meshes: [mesh], textures: [], addAllToScene() {} };
  };
  const block = await installBlock(scene, { addShadowCaster() {} }, sites, true, load);
  assert.equal(block.samples().length, 1);
  for (const x of [0, 30, 100, 0]) {
    block.select(x, 0);
    for (const mesh of meshes) {
      assert.ok(mesh.isVerticesDataPresent('previousWorld0'));
      if (!mesh.isEnabled()) continue;
      const data = mesh._thinInstanceDataStorage;
      assert.equal(data.previousMatrixData, data.matrixData);
    }
    if (x < 100) assert.equal(meshes[0]._thinInstanceDataStorage.previousMatrixData[12], x + 116);
  }
});

test('preparing tyre marks leaves no visible strip and the first skid reuses the material', async (t) => {
  const { tyreTrails } = await import('../../src/babylon/tyre-trails.js');
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const paint = tyreTrails(scene, { roadAt: () => 15 }, [1.3, 0.7]);
  const mesh = paint.prepare();
  const material = mesh.material;
  assert.equal(mesh.isEnabled(), false);
  assert.ok(mesh.getVerticesData('position').every((n) => n === 0));
  prepareInstances(
    scene,
    () => {
      scene.onBeforeRenderObservable.notifyObservers(scene);
      assert.equal(mesh.isEnabled(), true);
    },
    true,
    [mesh]
  );
  assert.equal(mesh.isEnabled(), false);
  const car = { x: 0, y: 0, heading: 0, speed: 12, pressure: 1, slide: 0, wet: 0 };
  paint(car, 0);
  paint({ ...car, x: 0.45 }, 0.04);
  assert.equal(mesh.isEnabled(), true);
  assert.equal(mesh.material, material);
  assert.equal(scene.meshes.length, 1);
});
