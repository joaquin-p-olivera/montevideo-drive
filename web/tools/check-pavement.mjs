import { drivewaySpan } from '../src/driveway-wear.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  Float32BufferAttribute,
  BoxGeometry,
  InstancedMesh,
  Matrix4,
  ShaderLib,
  MeshStandardMaterial,
} from 'three';
import { loadCity } from '../src/data.js';
import { groundContacts, streetContact } from '../src/street-contact.js';
import { pavementFinish } from '../src/pavement.js';

globalThis.fetch = async (path) => new Response(await readFile(new URL(path, import.meta.url)));
const city = await loadCity('../public/assets');
const props = JSON.parse(await readFile(new URL('../public/assets/props.json', import.meta.url)));
const { curb_pos: c, curb_idx: idx } = city.arrays;
// Validate the gradient's vertex convention against every quad in this export.
assert.equal(c.length % 12, 0);
assert.equal(idx.length, c.length / 2);
for (let i = 0; i < c.length; i += 12) {
  for (const [a, b] of [
    [i, i + 9],
    [i + 3, i + 6],
  ]) {
    assert.equal(c[a], c[b]);
    assert.equal(c[a + 1], c[b + 1]);
    assert.ok(Math.abs(c[b + 2] - c[a + 2] - 0.15) < 0.001);
  }
}
const start = performance.now();
const contact = streetContact(city, props);
const drives = contact.userData.drives;
const curb = [-4, 0, 0, 4, 0, 0, 4, 0, 0.15, -4, 0, 0.15];
assert.equal(drivewaySpan([0, 3, 0, 0, 3, 1], curb).depth, 3);
for (const gate of [
  [0, 3, 0, 0, 3, 0],
  [0, 3, 0, Math.PI, 3, 1],
  [0, 8, 0, 0, 3, 1],
  [5, 3, 0, 0, 3, 1],
])
  assert.equal(drivewaySpan(gate, curb), null);
console.log('Vehicle gates with matched curb', drives.userData.accepted);
assert.ok(drives.userData.accepted === 37 && drives.image.data.some((v, i) => i % 4 === 3 && v > 0));
const { width, height, data } = contact.image;
console.log(width, height, 'R8, contact generation', Math.round(performance.now() - start), 'ms');
assert.equal(data.byteLength, width * height);
assert.ok(Math.max(width, height) <= 4096);
function sample(x, y) {
  const i = Math.min(width - 1, Math.floor((x / city.size[0] + 0.5) * width));
  const j = Math.min(height - 1, Math.floor((y / city.size[1] + 0.5) * height));
  return data[j * width + i];
}
for (const [x, y] of props.containers) assert.ok(sample(x, y) > 170);
for (let i = 0; i < c.length; i += 12) assert.ok(sample(c[i], c[i + 1]) > 60);

const edge = streetContact(
  {
    size: [20, 20],
    buildings: [],
    arrays: {
      curb_pos: [-4, 0, 0, 4, 0, 0, 4, 0, 0.15, -4, 0, 0.15],
      wall_bld: [],
      wall_pos: [],
    },
  },
  { containers: [], lamps: [], furniture: { bins: [], benches: [] } }
).image;
const row = (j) => edge.data[(40 + j) * edge.width + 40];
assert.ok(row(0) > row(1) && row(1) > row(2) && row(2) > 0);
assert.equal(row(4), 0);

// Isolated synthetic wall, elevated ledge and rotated container. No contact
// under the ledge, no mirroring across the north/south axis.
const scene = {
  size: [20, 20],
  buildings: [[0]],
  arrays: {
    curb_pos: [],
    curb_idx: [],
    wall_bld: [0, 0, 0, 0, 0, 0],
    wall_pos: [-3, 5, 0, 3, 5, 0, 3, 5, 4, -3, 2, 3, 3, 2, 3, 3, 2, 4],
  },
};
const fixture = streetContact(scene, {
  containers: [[0, -5, 0, Math.PI / 2]],
  lamps: [],
  furniture: { bins: [], benches: [] },
});
const at = (x, y) => fixture.image.data[Math.floor(40 + y * 4) * 80 + Math.floor(40 + x * 4)];
assert.ok(at(0, 5) > 140);
assert.equal(at(0, 2), 0);
assert.ok(at(0, -4) > at(1, -5));
assert.equal(at(-3, -5), 0);

// Each wrapped material needs its own program even with identical Three.js flags.
const keys = new Set();
for (const kind of ['road', 'road_concrete', 'paint', 'curb', 'sidewalk']) {
  const material = new MeshStandardMaterial();
  pavementFinish(material, kind, contact, null, city.size);
  keys.add(material.customProgramCacheKey());
  const shader = { ...ShaderLib.standard, uniforms: {} };
  material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.uContact.value, contact);
  if (kind === 'sidewalk' || kind === 'curb') assert.equal(shader.uniforms.uDrive.value, drives);
  assert.equal(shader.fragmentShader.includes('discard;'), kind === 'paint');
  if (kind === 'road')
    for (const map of ['map', 'normalMap', 'roughnessMap'])
      assert.ok(shader.fragmentShader.includes('asphaltSample( ' + map + ','));
}
assert.equal(keys.size, 5);

const { roadWear } = await import('../src/road-wear.js');
const mask = roadWear(
  [20, 20],
  [
    {
      pts: [
        [-8, 0],
        [8, 0],
      ],
      width: 9,
      direction: 'forward',
      lane: 2,
    },
  ]
);
const wearAt = (y) => mask.image.data[Math.floor((y / 20 + 0.5) * 60) * 60 + 30];
assert.ok(wearAt(-1.22) > 170 && wearAt(-2.78) > 170);
assert.equal(wearAt(-2), 0);
assert.equal(wearAt(2.78), 0);
assert.equal(wearAt(0), 0);
const cityMask = roadWear(city.size, props.network);
assert.ok(cityMask.image.data.some((x) => x > 200));
assert.ok(cityMask.image.data.length <= 3072 ** 2);

// Actual instance transforms include the final pole correction and tree
// thinning. The distant LOD must never leave a second contact on the street.
const instance = (name, x, y, near = true) => {
  const mesh = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial(), 1);
  mesh.name = name;
  mesh.userData.instanceLOD = { near };
  mesh.setMatrixAt(0, new Matrix4().makeTranslation(x, 0, -y));
  return mesh;
};
const planter = instance('tree-trunks', -5, -4),
  duplicate = instance('tree-trunks', 4, -4, false);
const balcony = instance('wall', -5, 1);
balcony.geometry.setAttribute('finishData', new Float32BufferAttribute([1, 0, 0], 3));
balcony.setMatrixAt(0, new Matrix4().makeTranslation(-5, 4, -1));
const isolated = { w: 20, h: 20, heightAt: () => 0 };
groundContacts(
  fixture,
  isolated,
  [planter, duplicate, balcony, instance('signal-poles', 4, 1)],
  [[4, -4, 0, Math.PI / 2, 1]]
);
assert.ok(at(-5, -4) > at(-4, -4) && at(-4, -4) > 0);
assert.equal(at(-5, 1), 0);
assert.ok(at(4, 1) > 140 && at(5.625, -3.125) > 110);
assert.ok(at(4, -4) < 100);
const saved = fixture.image.data.slice();
groundContacts(fixture, isolated, [planter, duplicate]);
assert.deepEqual(fixture.image.data, saved);

const { solanoWalk } = await import('../src/solano-walk.js');
const { Ground } = await import('../src/data.js');
const ground = new Ground(city);
const walk = solanoWalk(city, ground);
assert.notEqual(walk, city);
assert.equal(walk.arrays.road_pos, city.arrays.road_pos);
assert.equal(solanoWalk(walk, ground), walk);
const newSide = walk.arrays.sidewalk_idx.subarray(city.arrays.sidewalk_idx.length);
assert.ok(newSide.length > 240 && newSide.every((i) => i < walk.arrays.sidewalk_pos.length / 3));
assert.ok(walk.arrays.sidewalk_pos.subarray(city.arrays.sidewalk_pos.length).every(Number.isFinite));
assert.ok(walk.arrays.curb_idx.subarray(idx.length).every((i) => i < walk.arrays.curb_pos.length / 3));

// Decode the same tree centre across a cell seam. Ignore the far LOD.
const roots = fixture.userData.roots.image.data;
for (const j of [2, 3]) {
  const i = 2,
    k = 4 * (j * 10 + i);
  assert.equal(roots[k + 3], 255);
  assert.equal((i + 0.5 + (roots[k] - 128) / 80) * 2 - 10, -5);
  assert.equal((j + 0.5 + (roots[k + 1] - 128) / 80) * 2 - 10, -4);
}
assert.equal(roots[4 * 37 + 3], 0);
const { curbStations } = await import('../src/world.js');
const corner = [0, 0, 0, 3, 0, 0, 3, 0, 0.15, 0, 0, 0.15, 3, 0, 0, 3, 4, 0, 3, 4, 0.15, 3, 0, 0.15];
assert.deepEqual([...curbStations(corner, [0, 1, 2, 3, 4, 5, 6, 7])], [0, 3, 3, 0, 3, 7, 7, 3]);
assert.ok(curbStations(c, idx).every(Number.isFinite));
