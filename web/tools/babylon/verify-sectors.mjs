// Run after build:babylon. Read the same gzip files that Pages serves,
// including sectors outside the two matched camera routes.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {geometry} from '../../src/babylon/sectors.js';
import {decodeCityBuffer} from '../../src/data.js';

const root = new URL('../../public/babylon/sectors/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('index.json', root)));
async function read(file) {
  const bytes = gunzipSync(await readFile(new URL(file, root)));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

const city = decodeCityBuffer(manifest, await read(manifest.core));
assert.ok(city.arrays.roof_idx.length > 0);
const seen = new Set();
let triangles = 0;
for (const tile of manifest.tiles) {
  assert.ok(!seen.has(tile.file), tile.file);
  seen.add(tile.file);
  const groups = geometry(tile, await read(tile.file));
  assert.ok(groups.length, tile.file);
  for (const group of groups) {
    const {indices, positions, normals, uv, colors} = group;
    assert.equal(indices.length, tile[group.kind]);
    assert.equal(indices.length % 3, 0);
    assert.ok(indices.every((n, i) => n === i), tile.file);
    for (const values of [positions, normals, uv, colors]) {
      assert.ok(values.every(Number.isFinite), tile.file);
    }
    triangles += indices.length / 3;
  }
}
assert.ok(seen.size && triangles);
console.log('Verified', seen.size, 'published sectors and', triangles, 'roof and marking triangles');
