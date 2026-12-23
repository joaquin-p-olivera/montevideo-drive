import * as Geo from '../src/geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { curbFaces, finish17, streetUV, vegetation } from '../src/corridor/street17.js';
import { buildTrees } from '../src/props.js';

function geometry(xyz, index) {
  const g = new Geo.Streams();
  g.setAttribute('position', new Geo.Floats(xyz, 3));
  g.setIndex(index);
  return g;
}

test('same street texture coordinates on both sides of a sector boundary', () => {
  const a = { geometry: geometry([256, 19, -80], [0]) };
  const b = { geometry: geometry([0, 19, -80], [0]) };
  for (const period of [3, 1.85, 6]) {
    streetUV(a, { x: -256, z: 256 }, period);
    streetUV(b, { x: 0, z: 256 }, period);
    assert.deepEqual(a.geometry.attributes.uv.array, b.geometry.attributes.uv.array);
  }
});

test('curbs match duplicated GLB coordinates, never bridging a diagonal or a flush crossing', () => {
  // A square with two triangles that share no indices.
  const pos = [0, 0, 0, 1, 0, 0, 1, 0, -1, 0, 0, 0, 1, 0, -1, 0, 0, -1];
  const road = geometry(pos, [0, 1, 2, 3, 4, 5]);
  const walk = geometry(
    pos.map((v, i) => (i % 3 === 1 ? 0.13 : v)),
    [0, 1, 2, 3, 4, 5]
  );
  const walls = curbFaces(road, walk);
  assert.equal(walls.index.count, 4 * 6);
  assert.ok(walls.attributes.position.array.every(Number.isFinite));
  assert.ok(road.attributes.curbEdge.array.every((x) => x === 1));
  assert.ok(walk.attributes.curbEdge.array.every((x) => x === 1));
  assert.equal(curbFaces(road, geometry(pos, [0, 1, 2, 3, 4, 5])), null);
});

test('regional street geometry closes the actual 13 cm lip and preserves both driving surfaces', async () => {
  const dir = new URL('../public/corredor/', import.meta.url);
  const catalog = JSON.parse(await readFile(new URL('world.json', dir)));
  const tile = catalog.tiles.find((t) => t.id === 'x-21_y0');
  const bytes = gunzipSync(await readFile(new URL(tile.assets.streets.path + '.gz', dir)));
  const { scene } = await new Geo.AssetReader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    ''
  );
  const street = scene.getObjectByName('road').geometry;
  const walk = scene.getObjectByName('sidewalk').geometry;
  const before = [street, walk].map((g) => [g.attributes.position.array.slice(), g.index.array.slice()]);
  const walls = curbFaces(street, walk);
  assert.ok(walls.index.count > 1000);
  const p = walls.attributes.position;
  for (let i = 0; i < p.count; i += 4) assert.ok(Math.abs(p.getY(i + 3) - p.getY(i) - 0.13) < 0.001);
  assert.deepEqual(
    [street, walk].map((g) => [g.attributes.position.array, g.index.array]),
    before
  );
});

test('Ultra asphalt and sidewalk retain their shader details in corridor coordinates', () => {
  for (const kind of ['road', 'sidewalk', 'curb']) {
    const mat = finish17(new Geo.Finish(), kind, new Geo.Raster(), new Geo.Raster(), new Geo.Raster());
    assert.equal(mat.userData.surface, kind);
    assert.ok(mat.uniforms.wear.value);
  }
});

test('tree instances retain world placement and select a single LOD as the camera approaches', () => {
  const trees = buildTrees(
    [[0, 0, 0, 10, 3, '']],
    { default: [0.12, 0.24, 0.07] },
    { foliage: { ash: new Geo.Raster() } }
  );
  const group = new Geo.Assembly();
  group.position.set(-256, 0, 0);
  const src = new Geo.Batch(Geo.box(), new Geo.Finish(), 1);
  src.userData.prototype = 'tree';
  src.setMatrixAt(0, new Geo.Pose().makeScale(3, 10, 3).setPosition(16, 0, -32));
  group.add(src);
  const culler = vegetation(group, { trees, shelters: [], stops: [] });
  const camera = new Geo.View(58, 1, 0.1, 300);
  for (const distance of [125, 28, 225]) {
    camera.position.set(-240, 4, -32 + distance);
    camera.updateMatrixWorld();
    culler.update(camera, 0.25);
    const visible = group.children.filter((m) => m.count);
    assert.equal(visible.length, distance > 205 ? 0 : 2);
    for (const mesh of visible) {
      assert.equal(mesh.userData.instanceLOD.near, distance < 85);
      const p = new Geo.Point().setFromMatrixPosition(new Geo.Pose().fromArray(mesh.instanceMatrix.array));
      assert.equal(mesh.localToWorld(p).x, -240);
    }
  }
});
