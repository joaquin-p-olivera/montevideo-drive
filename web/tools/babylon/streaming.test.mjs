import test from 'node:test';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { Mesh, NullEngine, Scene, StandardMaterial, Vector3, VertexBuffer } from '@babylonjs/core';
import { streaming, sunlightRange } from '../../src/babylon/streaming.js';

test('the residency window preloads, evicts, and restores WebGPU geometry with shared materials', (t) => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  t.after(() => engine.dispose());
  const player = new Mesh('player', scene),
    sky = new Mesh('sky', scene);
  const shadowMap = { renderList: [player] },
    mirror = { renderList: [] };
  const materials = new Map([
    ['wall', new StandardMaterial('wall', scene)],
    ['sea', new StandardMaterial('sea', scene)],
  ]);
  const tile = (x, kind = 'wall', width = 2) => ({
    materials,
    g: {
      kind,
      positions: Float32Array.of(x, 0, 0, x + width, 0, 0, x, 1, 0),
      indices: Uint32Array.of(0, 1, 2),
      normals: new Float32Array(9),
      uv: new Float32Array(6),
      colors: new Float32Array(12),
      uv2: new Float32Array(6),
    },
  });
  const sources = [tile(0), tile(115), tile(500), tile(0, 'sea'), tile(-200, 'wall', 180)];
  const view = streaming(scene, sources, { getShadowMap: () => shadowMap }, mirror);
  const select = (x, level = 0) => view.select(new Vector3(x, 0, 0), level);
  assert.equal(scene.meshes.length, 2);
  select(0);
  const initial = view.stats();
  const sourceBytes = 5 * (9 + 3 + 9 + 6 + 12 + 6) * 4;
  assert.equal(view.work().sourceGeometryBytes, sourceBytes);
  assert.equal(initial.activeTiles, 3);
  assert.equal(initial.residentTiles, 4);
  assert.equal(initial.residentBytes, 4 * (9 + 3 + 9 + 6 + 12 + 6) * 4);
  assert.equal(shadowMap.renderList.length, 3);
  assert.equal(mirror.renderList.length, 4);
  const mesh = scene.getMeshByName('wall');
  assert.ok(mesh.isVerticesDataPresent(VertexBuffer.UV2Kind));
  assert.equal(mesh.material, materials.get('wall'));
  const history = mesh.material.prePassConfiguration.previousWorldMatrices;
  history[mesh.uniqueId] = mesh.getWorldMatrix().clone();
  history[player.uniqueId] = player.getWorldMatrix().clone();
  select(-25);
  assert.ok(history[mesh.uniqueId]);
  assert.equal(view.stats().evictedTiles, 0);
  select(500);
  assert.ok(mesh.isDisposed());
  assert.equal(Object.hasOwn(history, mesh.uniqueId), false);
  assert.ok(history[player.uniqueId]);
  assert.ok(mirror.renderList.includes(sky));
  assert.equal(view.stats().residentTiles, 1);
  assert.equal(view.stats().evictedTiles, 4);
  assert.equal(view.work().sourceGeometryBytes, sourceBytes);
  assert.equal(view.work().residentBytes, sourceBytes / 5);
  assert.ok(!mirror.renderList.includes(mesh) && !shadowMap.renderList.includes(mesh));
  assert.ok(mirror.renderList.includes(player) && shadowMap.renderList.includes(player));
  select(0);
  assert.equal(view.stats().residentBytes, initial.residentBytes);
  assert.equal(view.stats().residentTriangles, initial.residentTriangles);
  assert.equal(scene.getMeshByName('wall').material, materials.get('wall'));
  const counts = [];
  for (let level = 0; level < 5; level++) {
    select(250, level);
    counts.push(view.stats().activeTiles);
  }
  // Water reaches the sky at all quality levels, unlike urban geometry.
  assert.deepEqual(counts, [1, 2, 2, 4, 2]);
  select(278);
  assert.ok(scene.getMeshByName('sea').isEnabled());
  select(360);
  assert.equal(scene.getMeshByName('sea'), null);

  // Repeated crossings must not retain one empty dictionary slot per eviction.
  for (let lap = 0; lap < 20; lap++) {
    select(0);
    select(500);
  }
  const remaining = scene.getMeshByName('wall');
  assert.equal(scene._getGeometryByUniqueId(remaining.geometry.uniqueId), remaining.geometry);
  assert.equal(materials.get('wall').meshMap[remaining.uniqueId], remaining);
  assert.equal(Object.keys(scene._geometriesByUniqueId).length, scene.geometries.length);
  assert.equal(Object.keys(materials.get('wall').meshMap).length, 1);
  assert.equal(Object.keys(materials.get('sea').meshMap).length, 0);
});

test('only higher profiles extend structural shadows from the ground to the drone', () => {
  assert.deepEqual(sunlightRange(0, 80), sunlightRange(0, 0));
  const street = sunlightRange(2, 0);
  const overhead = sunlightRange(2, 25);
  assert.ok(street.reach > 52);
  assert.ok(overhead.width > street.width);
  assert.ok(overhead.reach > street.reach && overhead.reach < 105);
});

test('prefetch is bounded, prioritises nearby meshes and drops stale work after teleport', (t) => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  t.after(() => engine.dispose());
  const sources = Array.from({ length: 12 }, (_, i) => ({
    materials: new Map(),
    g: {
      kind: 'wall',
      positions: Float32Array.of(120 - i, 0, 0, 121 - i, 0, 0, 120 - i, 1, 0),
      indices: Uint16Array.of(0, 1, 2),
      normals: new Float32Array(9),
      uv: new Float32Array(6),
      colors: new Float32Array(12),
    },
  }));
  const shadow = { renderList: [] };
  const view = streaming(scene, sources, { getShadowMap: () => shadow }, {}, { smoothUploads: true });
  view.select(Vector3.Zero(), 0);
  assert.equal(view.stats().queuedUploads, 12);
  view.prefetch();
  assert.ok(view.stats().residentTiles > 0 && view.stats().residentTiles <= 4);
  assert.equal(scene.meshes[0].getBoundingInfo().boundingBox.minimum.x, 109);
  assert.equal(scene.meshes[0].isEnabled(), false);
  view.select(new Vector3(8, 0, 0), 0);
  assert.equal(view.stats().activeTiles, 5);
  assert.equal(scene.meshes[0].isEnabled(), true);
  view.select(new Vector3(500, 0, 0), 0);
  view.prefetch();
  assert.equal(view.stats().queuedUploads, 0);
  assert.equal(view.stats().residentTiles, 0);
});

for (const [count, distance, limit] of [
  [12, 165, 4],
  [90, 500, 12],
  [1000, 550, 12],
]) {
  test(`driving hides a block of ${count} immediately, spreads releases and cancels stale releases on reversal`, (t) => {
    const engine = new NullEngine(),
      scene = new Scene(engine);
    t.after(() => engine.dispose());
    const sources = Array.from({ length: count }, () => ({
      materials: new Map(),
      g: {
        kind: 'wall',
        positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
        indices: Uint16Array.of(0, 1, 2),
        normals: new Float32Array(9),
        uv: new Float32Array(6),
        colors: new Float32Array(12),
      },
    }));
    const shadow = { renderList: [] },
      mirror = { renderList: [] };
    const view = streaming(scene, sources, { getShadowMap: () => shadow }, mirror, { smoothUploads: true });
    view.select(Vector3.Zero(), 0);
    const far = new Vector3(distance, 0, 0);
    view.select(far, 0);
    assert.equal(view.stats().queuedReleases, count);
    assert.ok(scene.meshes.every((m) => !m.isEnabled()));
    assert.equal(mirror.renderList.length + shadow.renderList.length, 0);
    view.prefetch();
    const released = view.stats().evictedTiles;
    assert.ok(released > 0 && released <= limit);
    view.select(Vector3.Zero(), 0);
    view.prefetch();
    assert.equal(view.stats().evictedTiles, released);
    assert.equal(view.stats().uploadedTiles, count + released);
    assert.equal(view.stats().activeTiles, count);
    assert.equal(view.stats().queuedReleases, 0);
    view.select(far, 0);
    for (let i = 0; i < count; i++) view.prefetch();
    assert.equal(view.stats().residentBytes, 0);
  });
}

test('dense metal retains one resident mesh with two independently bounded draws', (t) => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  t.after(() => engine.dispose());
  const shadow = { renderList: [] };
  const source = {
    materials: new Map(),
    g: {
      kind: 'metal',
      positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 80, 0, 0, 79, 0, 0, 80, 1, 0),
      indices: Uint16Array.from({ length: 9000 }, (_, i) => (i + 3) % 6),
      normals: new Float32Array(18),
      uv: new Float32Array(12),
      colors: new Float32Array(24),
    },
  };
  const view = streaming(scene, [source], { getShadowMap: () => shadow }, {}, { spatial: true });
  for (let i = 0; i < 2; i++) {
    view.select(Vector3.Zero(), 0);
    assert.equal(view.stats().residentTriangles, 3000);
    assert.equal(shadow.renderList.length, 1);
    const [left, right] = scene.meshes[0].subMeshes;
    assert.equal(left.getBoundingInfo().boundingBox.maximum.x, 1);
    assert.equal(right.getBoundingInfo().boundingBox.minimum.x, 79);
    view.select(new Vector3(500, 0, 0), 0);
    assert.equal(view.stats().residentTiles, 0);
  }
});

test('separate sector replies share a refresh and are visible by the ready barrier', async (t) => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  t.after(() => engine.dispose());
  const data = gzipSync(new Uint8Array(84));
  t.mock.method(globalThis, 'fetch', async () => new Response(data));
  const shadow = { renderList: [] };
  const options = { smoothUploads: true, spatial: true };
  const view = streaming(scene, [], { getShadowMap: () => shadow }, {}, options);
  const index = Array.from({ length: 8 }, (_, i) => ({
    file: i + '.gz',
    bounds: [0, 0, 1, 1],
    roof: 3,
    mark: 0,
  }));
  view.connect(index, (g) => ({ g, materials: new Map() }));
  view.select(new Vector3(116, 0, 188), 0);
  await view.ready();
  assert.equal(view.stats().refreshes, 2);
  assert.equal(view.stats().activeTiles, 8);
  view.prefetch();
  assert.equal(view.stats().refreshes, 2);
});

const wallTile = (x) => ({
  materials: new Map(),
  g: {
    kind: 'wall',
    positions: Float32Array.of(x, 0, 0, x + 1, 0, 0, x, 1, 0),
    indices: Uint16Array.of(0, 1, 2),
    normals: new Float32Array(9),
    uv: new Float32Array(6),
    colors: new Float32Array(12),
  },
});

test('drone retains one bounded return view and excludes disabled meshes from every draw list', (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const shadow = { renderList: [] },
    mirror = { renderList: [] };
  const home = Vector3.Zero(),
    far = new Vector3(700, 0, 0);
  const view = streaming(
    scene,
    [wallTile(0), wallTile(1), wallTile(2), wallTile(700), wallTile(1400)],
    { getShadowMap: () => shadow },
    mirror,
    { smoothUploads: true, landingBudget: 300 }
  );
  view.select(home, 0);
  const originals = scene.meshes.slice();
  view.select(home, 0, 25, true);
  view.select(far, 0, 25, true);
  assert.equal(view.work().landingBytes, 300);
  assert.equal(view.stats().residentTiles, 3);
  assert.equal(view.stats().activeTiles, 1);
  for (const m of originals.slice(0, 2)) {
    assert.equal(m.isEnabled(), false);
    assert.ok(!shadow.renderList.includes(m) && !mirror.renderList.includes(m));
  }
  view.select(new Vector3(1400, 0, 0), 0, 25, true);
  assert.equal(view.stats().residentTiles, 3);
  const before = view.work().uploadedTiles;
  view.select(home, 0);
  assert.equal(view.work().uploadedTiles - before, 1);
  assert.equal(view.work().reused, 2);
  assert.equal(view.work().landingBytes, 0);
  assert.equal(view.stats().activeTiles, 3);
  assert.equal(view.stats().queuedReleases, 1);
  assert.equal(shadow.renderList.length, 3);
  assert.equal(mirror.renderList.length, 3);
  view.prefetch();
  assert.equal(view.stats().residentTiles, 3);
  view.select(far, 0);
  assert.equal(view.stats().residentTiles, 1);
});

test('switching between distant buses retires the first bus area in batches and keeps the car', (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const shadow = { renderList: [] },
    mirror = { renderList: [] };
  const view = streaming(
    scene,
    [wallTile(0), ...Array.from({ length: 100 }, () => wallTile(700)), wallTile(1400)],
    { getShadowMap: () => shadow },
    mirror,
    { smoothUploads: true }
  );
  view.select(Vector3.Zero(), 0);
  view.select(new Vector3(700, 0, 0), 0, 0, true);
  const reserved = view.work().landingBytes;
  view.select(new Vector3(1400, 0, 0), 0, 0, true);
  assert.equal(view.work().queuedReleases, 100);
  assert.equal(view.work().landingBytes, reserved);
  assert.equal(view.stats().activeTiles, 1);
  assert.equal(shadow.renderList.length, 1);
  assert.equal(mirror.renderList.length, 1);
  view.prefetch();
  assert.ok(view.work().queuedReleases >= 88 && view.work().queuedReleases < 100);
  view.select(Vector3.Zero(), 0);
  assert.equal(view.work().reused, 1);
});
