import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { buildBuildingDetails } from '../src/bdetails.js';
import { decodeCity } from '../src/data.js';
import { validateCuts, panelLevels, capAbove, batchRanges } from '../src/panels.js';
import { matchedElevations } from '../src/solano.js';
import { panelData } from './panel-data.mjs';

const read = (name) => readFile(new URL('../public/assets/' + name, import.meta.url), 'utf8');
const city = decodeCity(JSON.parse(await read('city.json')), await read('city.b64.txt'));
const { bdetails } = JSON.parse(await read('props.json'));
const manual = new Set(matchedElevations(city).rows.map((row) => row[0]));
manual.add(1008);
const { doc, panels, walls, doors, bin } = await panelData(city, bdetails, manual);
assert.equal(new Set(panels.map((p) => p.building)).size, panels.length);
assert.equal(doc.buffers[0].byteLength, bin.length);
const first = panels[0];
assert.throws(() => validateCuts(city, bdetails, panels, new Set([first.building])), /Stale/);
assert.throws(
  () => validateCuts(city, bdetails, [{ ...first, bottom: first.bottom + 0.1 }], manual),
  /Stale/
);
const entrance = panels.find((p) => p.entry);
assert.throws(() => validateCuts(city, bdetails, [{ ...entrance, entry: [0, 0, 0] }], manual), /Stale/);
for (const p of panels) {
  const b = city.buildings[p.building];
  assert.ok(!b[3] && !b[11]);
  if (p.photos === 0) {
    assert.equal(p.footprint, null);
    assert.ok(Number.isInteger(p.door));
    assert.ok(!p.features.includes('balcony'));
    assert.ok(b[1] <= 14 && p.distance >= 2);
  } else {
    assert.ok(p.photos >= 2 && p.footprint != null);
  }
  assert.equal(p.features.filter((f) => f === 'door').length, Number(p.door !== null));
  assert.ok(p.near.length && p.far.length);
  for (const i of p.triangles) assert.ok(city.arrays.wall_front[i] < 2 || b[4] < 1);
}
const meshes = doc.meshes[0].primitives.map((prim, i) => {
  const pos = doc.accessors[prim.attributes.POSITION];
  const sky = doc.accessors[prim.attributes._SKY];
  assert.ok(sky.normalized && sky.count === pos.count);
  const byte = doc.bufferViews[sky.bufferView].byteOffset;
  assert.ok(bin.subarray(byte, byte + 4 * sky.count).some((x, j) => j % 4 === 0 && x > 0 && x < 250));
  const idx = doc.accessors[prim.indices];
  const start = doc.bufferViews[idx.bufferView].byteOffset;
  const Index = idx.componentType === 5123 ? Uint16Array : Uint32Array;
  const indices = new Index(bin.buffer, bin.byteOffset + start, idx.count);
  assert.ok(indices.every((j) => j < pos.count));
  const ranges = panels.flatMap((p) => [...p.near, ...p.far]).filter((r) => r.primitive === i);
  let next = 0;
  for (const r of ranges.sort((a, b) => a.firstTriangle - b.firstTriangle)) {
    assert.equal(r.firstTriangle, next);
    next += r.count;
  }
  assert.equal(next * 3, idx.count);
  return new THREE.Mesh(new THREE.BufferGeometry().setIndex(new THREE.BufferAttribute(indices, 1)));
});
const copy = structuredClone(panels);
batchRanges(copy, meshes);
const total = meshes.reduce((n, m) => n + m.geometry.index.count / 3, 0);
let cursor = 0;
for (const r of copy
  .flatMap((p) => [...p.near, ...p.far])
  .sort((a, b) => a.firstTriangle - b.firstTriangle)) {
  assert.equal(r.primitive, 0);
  assert.equal(r.firstTriangle, cursor);
  cursor += r.count;
}
assert.equal(cursor, total);
assert.throws(
  () => batchRanges([{ near: [{ primitive: 0, firstTriangle: 0, count: total }], far: [] }], meshes),
  /Invalid/
);
const update = panelLevels(panels, meshes, 84);
function step(dx, level) {
  update(first.center.clone().add(new THREE.Vector3(dx, 0, 0)));
  assert.equal(first.active, level);
  for (const [i, m] of meshes.entries()) {
    const expected = panels
      .flatMap((p) => p[p.active])
      .filter((r) => r.primitive === i)
      .reduce((n, r) => n + 3 * r.count, 0);
    assert.equal(m.geometry.drawRange.count, expected);
  }
}
for (const [d, l] of [
  [80, 'near'],
  [90, 'near'],
  [100, 'far'],
  [90, 'far'],
  [80, 'near'],
])
  step(d, l);
assert.equal(
  capAbove([new THREE.Vector3(), new THREE.Vector3(0, 5, 0), new THREE.Vector3(4, 5, 0)], 3).length,
  4
);
console.log('PBR', panels.length, 'fronts', walls.size, 'wall triangles', doors.size, 'entries');

// Removing an entrance must not recolour unrelated doors elsewhere.
const records = [
  [1, 0, 1, 0, 0],
  [2, 0, 1, 0, 0],
  [3, 0, 1, 0, 0],
];
const details = { doors: records, acs: [], rooms: [], tanks: [], awnings: [] };
const original = buildBuildingDetails(details)[0];
const reduced = buildBuildingDetails({ ...details, panelDoors: new Set([records[0]]) })[0];
assert.equal(reduced.count, 2);
assert.deepEqual(original.instanceColor.array.slice(3), reduced.instanceColor.array);
