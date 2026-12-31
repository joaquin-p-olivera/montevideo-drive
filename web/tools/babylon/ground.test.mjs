import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pavementField } from '../../src/babylon/rain-field.js';

test('pavement keeps one physical wear field for road, markings and reflection masks', () => {
  const size = 128,
    roughness = new Uint8ClampedArray(size * size * 4).fill(196);
  const cracks = new Uint8ClampedArray(roughness.length);
  const a = pavementField(size, roughness, cracks);
  assert.deepEqual(a, pavementField(size, roughness, cracks));
  let puddles = 0,
    exposed = 0;
  for (let i = 0; i < roughness.length; i += 4) {
    assert.equal(a.wet[i], a.dry[i]);
    assert.ok(a.wet[i + 1] < a.dry[i + 1]);
    assert.ok(a.wet[i + 2] > a.dry[i + 2]);
    assert.equal(a.paint[i + 3], 255);
    assert.equal(a.dry[i + 3], a.wet[i + 3]);
    assert.ok(a.dry[i + 3] > 0 && a.dry[i + 3] < 255);
    if (a.wet[i + 1] < 32) puddles++;
    if (a.wet[i + 1] > 145) exposed++;
  }
  assert.ok(Math.min(puddles, exposed) > 0.1 * size * size);
  assert.ok(puddles < 0.36 * size * size);
  const b = pavementField(size, roughness, cracks.fill(255));
  assert.ok(b.wet[3] < a.wet[3]);
  for (const key of ['wet', 'dry', 'paint']) {
    assert.ok(b[key][0] < a[key][0]);
  }
});

test('integral rain toggles the planar pass independently of exposure and surface relief', async (t) => {
  const { NullEngine, Scene, Plane, Vector3, PBRMaterial, RawTexture } = await import('@babylonjs/core');
  const { rainfall } = await import('../../src/babylon/rain.js');
  const engine = new NullEngine(),
    scene = new Scene(engine);
  t.after(() => {
    scene.dispose();
    engine.dispose();
  });
  const pilot = {
    integral: true,
    rig: { floor: Plane.FromPositionAndNormal(Vector3.Zero(), Vector3.Down()) },
  };
  const tile = () => RawTexture.CreateRGBATexture(new Uint8Array([250, 192, 10, 255]), 1, 1, scene);
  const maps = { wet: tile(), dry: tile() };
  const roads = ['road', 'road_concrete'].map((kind, i) => {
    const mat = new PBRMaterial(kind, scene);
    mat.metadata = { pavement: maps };
    mat.bumpTexture = tile();
    return { mat, s: { tint: [0.9 - 0.5 * i, 0.94 - 0.5 * i, 0.97 - 0.5 * i] } };
  });
  const toggle = rainfall(scene, roads, [0, 0, 0], [0, -1, 0], null, pilot);
  const { width, height } = pilot.mirror.getSize();
  assert.deepEqual([width, height], [1280, 720]);
  assert.equal(pilot.mirror.level, 0.66);
  assert.equal(pilot.mirror.mirrorPlane, pilot.rig.floor);
  const before = scene.textures.length;
  for (const [wet, planar] of [
    [true, true],
    [true, false],
    [false, false],
    [false, true],
    [true, true],
  ]) {
    toggle(wet, planar);
    for (const { mat, s } of roads) {
      assert.equal(mat.reflectionTexture, wet && planar ? pilot.mirror : null);
      assert.equal(mat.metallicTexture, wet ? maps.wet : maps.dry);
      assert.equal(mat.bumpTexture.level, wet ? 0.18 : 0.65);
      assert.equal(mat.albedoColor.r, s.tint[0] * (wet ? 0.83 : 1.07));
    }
  }
  toggle(0.5, true);
  assert.equal(pilot.mirror.level, 0.33);
  assert.equal(roads[0].mat.bumpTexture.level, (0.65 + 0.18) / 2);
  assert.equal(roads[0].mat.reflectionTexture, pilot.mirror);
  toggle(0, true);
  assert.equal(roads[0].mat.reflectionTexture, null);
  assert.equal(scene.textures.length, before);
});

test('coastal paving keeps the bands, exposed grain and darker sediment along joints', async () => {
  const { weatherPaving } = await import('../../src/babylon/ground.js');
  const size = 240;
  function render(path, deposit) {
    const pixels = new Uint8ClampedArray(size * size * 4).fill(148);
    const field = new Uint8ClampedArray(pixels.length).fill(deposit ? 116 : 3);
    const patch = 4 * (20 * size + 60);
    pixels[patch - 4] = 120;
    pixels[patch + 4] = 164;
    weatherPaving(pixels, size, path, field);
    return (x, channel = 0) => pixels[4 * (size * 20 + x) + channel];
  }
  const clean = render(false, false),
    worn = render(false, true),
    path = render(true, true);
  for (const x of [10, 130]) {
    assert.ok(worn(x, 1) < worn(x) * 0.75);
    assert.ok(worn(x + 20, 1) > worn(x + 20) * 0.9);
  }
  assert.ok(worn(59) < worn(60) && worn(60) < worn(61));
  assert.ok(worn(40) < worn(42) && worn(42) < worn(60));
  assert.ok(worn(42) / clean(42) < worn(60) / clean(60));
  assert.ok(worn(60) > 0.85 * clean(60) && worn(60) < clean(60));
  assert.ok(path(60) < worn(60) / 2 && path(60, 2) > path(60));
});

test('only frozen cells outside the reflected frustum are dropped from wet roads', async () => {
  const { Matrix, Vector3, BoundingInfo } = await import('@babylonjs/core');
  const { clipRoadMirror } = await import('../../src/babylon/rain.js');
  const mirror = { mirrorPlane: {} };
  const scene = { getTransformMatrix: () => Matrix.Identity() };
  const stats = clipRoadMirror(scene, mirror);
  function box(x) {
    const b = new BoundingInfo(new Vector3(x, -0.5, 0.1), new Vector3(x + 0.5, 0.5, 0.6));
    return { isWorldMatrixFrozen: true, isInFrustum: (planes) => b.isInFrustum(planes) };
  }
  const near = box(0.9),
    hidden = box(-20),
    moving = { isWorldMatrixFrozen: false };
  const list = [near, hidden, moving, hidden];
  assert.equal(mirror.getCustomRenderList(0, list, 3), null);
  scene.clipPlane = mirror.mirrorPlane;
  assert.deepEqual(mirror.getCustomRenderList(0, list, 3), [near, moving]);
  assert.deepEqual(stats, { candidates: 3, submitted: 2 });
  assert.equal(list.length, 4);
});

test('only registered rigid facade batches leave and reenter each mirror beyond its guard band', async (t) => {
  const { Matrix, NullEngine, Scene } = await import('@babylonjs/core');
  const { clipRoadMirror } = await import('../../src/babylon/rain.js');
  const { templates } = await import('../../src/babylon/blocks.js');
  const engine = new NullEngine(),
    scene = new Scene(engine);
  t.after(() => engine.dispose());
  const transforms = new Float32Array(32);
  for (const [i, x] of [1.9, 4].entries())
    Matrix.Translation(x - 116, 15, -188).copyToArray(transforms, 16 * i);
  const sources = ['More Buceo panels', 'More Buceo decks', 'More Buceo frames', 'moving'].map((name) => ({
    name,
    count: 2,
    instanceMatrix: { array: transforms },
    userData: {},
    material: { color: { r: 1, g: 1, b: 1 } },
    geometry: {
      attributes: {
        position: {
          array: new Float32Array([0, 0, 0, 0.1, 0, 0, 0, 0.1, 0]),
          count: 3,
        },
        normal: { array: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]) },
      },
    },
  }));
  const groups = templates(scene, sources, undefined, false, true);
  const list = groups.map((g) => g.mesh);
  const mirror = { mirrorPlane: {} };
  let projection = Matrix.Identity();
  const s = {
    clipPlane: mirror.mirrorPlane,
    getTransformMatrix: () => projection,
  };
  clipRoadMirror(s, mirror);
  const draw = () => mirror.getCustomRenderList(0, list, list.length);
  for (const g of groups) g.select(0, 0, 100);
  assert.deepEqual(draw(), list);
  for (const slot of [0, 1, 0]) {
    for (const g of groups) g.select(0, 0, 100, { skip: (_, i) => i !== slot * 16 });
    assert.deepEqual(draw(), slot ? [list[3]] : list);
    projection = Matrix.Translation(-3, 0, 0);
    assert.deepEqual(draw(), list);
    projection = Matrix.Identity();
  }
  assert.equal(list.length, 4);
});
