import { approachPaint } from '../../src/babylon/pereyra-paint.js';
import { unpackBackdrop } from '../../src/babylon/backdrop.js';
// Run after build:babylon. Read the same gzip files that Pages serves,
// including sectors outside the two matched camera routes.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { geometry } from '../../src/babylon/sectors.js';
import { matchedElevations } from '../../src/solano.js';
import { decodeCity, decodeCityBuffer } from '../../src/data.js';

const root = new URL('../../public/babylon/sectors/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('index.json', root)));
async function read(file) {
  const bytes = gunzipSync(await readFile(new URL(file, root)));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

const city = decodeCityBuffer(manifest, await read(manifest.core));
assert.ok(city.arrays.roof_idx.length > 0);
// Validate the published data against the WebGL export, independently of
// the cell writer. Equal counts alone would miss a swapped or repeated tile.
const asset = (name) => readFile(new URL('../../public/assets/' + name, import.meta.url));
const source = decodeCity(JSON.parse(await asset('city.json')), (await asset('city.b64.txt')).toString());
assert.deepEqual(city.buildings, source.buildings);
for (const [name, values] of Object.entries(source.arrays)) {
  if (!['roof_pos', 'roof_idx', 'roof_bld', 'mark_pos', 'mark_col'].includes(name))
    assert.deepEqual(city.arrays[name], values, name);
}
assert.ok(manifest.horizon, 'Missing or stale sky-access field');
assert.equal((await read(manifest.horizon)).byteLength, 4 * city.size[0] * city.size[1]);
const walls = new Set(city.arrays.wall_bld);
const surveyed = new Set(matchedElevations(city).rows.map(([id]) => id));
const glb = gunzipSync(await asset('panels.bin'));
const panels = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12))).extras.panels;
const panelIds = new Set(panels.map((p) => p.building));
const designs = new Set([...surveyed, ...panelIds, 1008]);
for (const id of designs) assert.ok(walls.has(id), 'Unmatched building ' + id);
console.log(
  'Wall owners',
  walls.size,
  'surveyed',
  surveyed.size,
  'panel owners',
  panelIds.size,
  'distinct designs',
  designs.size
);

const expected = new Map();
function record(kind, points, increment) {
  const key = kind + ':' + points.join(',');
  const count = (expected.get(key) ?? 0) + increment;
  assert.ok(count >= 0, 'Unexpected ' + key);
  if (count === 0) expected.delete(key);
  else expected.set(key, count);
}
function collect(arrays, kind, increment) {
  const pos = arrays[kind + '_pos'],
    idx = arrays[kind + '_idx'];
  for (let i = 0; i < (idx?.length ?? pos.length / 3); i += 3) {
    const points = [];
    for (let j = i; j < i + 3; j++) {
      const k = idx?.[j] ?? j;
      points.push(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2], kind === 'mark' ? arrays.mark_col[k] : 0);
    }
    record(kind, points, increment);
  }
}
// Include the reviewed splitter cut before counting streamed paint faces.
collect(approachPaint(source.arrays), 'mark', 1);
collect(source.arrays, 'roof', 1);
collect(city.arrays, 'roof', -1);
const seen = new Set();
let triangles = 0;
for (const tile of manifest.tiles) {
  assert.ok(!seen.has(tile.file), tile.file);
  seen.add(tile.file);
  const bytes = await read(tile.file);
  const values = new Float32Array(bytes);
  for (let i = 0; i < values.length; i += 21) {
    const points = [];
    for (let j = i; j < i + 21; j += 7) points.push(values[j], values[j + 1], values[j + 2], values[j + 6]);
    record(i < tile.roof * 7 ? 'roof' : 'mark', points, -1);
  }
  const groups = geometry(tile, bytes);
  assert.ok(groups.length, tile.file);
  for (const group of groups) {
    const { indices, positions, normals, uv, colors } = group;
    assert.equal(indices.length, tile[group.kind]);
    assert.equal(indices.length % 3, 0);
    assert.ok(
      indices.every((n, i) => n === i),
      tile.file
    );
    for (const values of [positions, normals, uv, colors]) {
      assert.ok(values.every(Number.isFinite), tile.file);
    }
    triangles += indices.length / 3;
  }
}
assert.equal(expected.size, 0, 'Missing roof or marking triangles');
assert.ok(seen.size && triangles);
console.log('Verified', seen.size, 'published sectors and', triangles, 'roof and marking triangles');

const belt = new Float32Array(await read(manifest.backdrop));
const { terrain, buildings, trees } = unpackBackdrop(belt);
assert.ok(terrain.length && buildings.length && trees.length && belt.every(Number.isFinite));
assert.throws(() => unpackBackdrop(belt.subarray(0, belt.length - 1)));
const [w, h] = city.size;
const outside = (x, z) => Math.abs(x - 116) >= w / 2 || Math.abs(z - 188) >= h / 2;
for (let i = 0; i < buildings.length; i += 20) assert.ok(outside(buildings[i + 12], buildings[i + 14]));
for (let i = 0; i < trees.length; i += 5) assert.ok(outside(trees[i], trees[i + 2]));
console.log('External scenery only', buildings.length / 20, 'buildings and', trees.length / 5, 'trees');
