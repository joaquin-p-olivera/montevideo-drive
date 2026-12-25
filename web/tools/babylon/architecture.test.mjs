import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { frontageRange } from '../../src/babylon/architecture.js';
import { furnishedLobby } from '../../src/babylon/rivera-probes.js';
import { glslChunk } from '../../src/babylon/city-material.js';
import { roomDepth, retailRoom } from '../../src/babylon/retail-room.js';

const load = (file) => readFileSync(new URL('../../public/models/buceo/rivera/' + file, import.meta.url));
const pack = load('frontages.glb');
const gltf = JSON.parse(pack.subarray(20, 20 + pack.readUInt32LE(12)));

test('both Blender elevations carry metric UVs, a second bake channel and surface color', () => {
  assert.equal(pack.toString('ascii', 0, 4), 'glTF');
  assert.equal(pack.readUInt32LE(8), pack.length);
  const png = load('frontages-light.png');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1024, 1024]);
  assert.equal(gltf.images, undefined);
  let triangles = 0;
  const tiers = new Set();
  for (const mesh of gltf.meshes) {
    const [site, tier] = mesh.name.split('-');
    tiers.add(site + '-' + tier);
    for (const primitive of mesh.primitives) {
      const attrs = primitive.attributes;
      const n = gltf.accessors[attrs.POSITION].count;
      for (const key of ['NORMAL', 'TEXCOORD_0', 'TEXCOORD_1', 'COLOR_0']) {
        assert.equal(gltf.accessors[attrs[key]].count, n);
      }
      const uv = gltf.accessors[attrs.TEXCOORD_1];
      const view = gltf.bufferViews[uv.bufferView];
      assert.equal(uv.componentType, 5126);
      const offset = 28 + pack.readUInt32LE(12) + (view.byteOffset ?? 0) + (uv.byteOffset ?? 0);
      for (let i = 0; i < n; i++)
        for (let k = 0; k < 2; k++) {
          const v = pack.readFloatLE(offset + i * (view.byteStride ?? 8) + k * 4);
          assert.ok(v > 0 && v < 1);
        }
      triangles += (gltf.accessors[primitive.indices].count / 3) * (site === 'diamantis' ? 4 : 1);
    }
  }
  assert.deepEqual(tiers, new Set(['diamantis-shell', 'diamantis-fine', 'mural-shell', 'mural-fine']));
  assert.ok(triangles > 10000 && triangles < 22000);
});

test('detail drops before the envelope and both tiers resist boundary oscillation', () => {
  assert.equal(frontageRange('diamantis', true, false, -96, 179), true);
  assert.equal(frontageRange('diamantis', true, false, -96, 174), false);
  assert.equal(frontageRange('diamantis', true, true, -96, 174), true);
  assert.equal(frontageRange('diamantis', false, false, -96, 125), true);
  assert.equal(frontageRange('diamantis', false, true, -96, 92), false);
  assert.equal(frontageRange('mural', false, false, -117, 85), false);
  assert.equal(frontageRange('mural', false, true, -117, 85), true);
});

test('the old room depth and both corner clearances survive the new shop lighting', () => {
  for (const w of [1.22, 2.16]) {
    assert.equal(roomDepth(true, w, true), roomDepth(true, w, false));
  }
  assert.equal(roomDepth(true, 2.6, false), 0.98);
  assert.equal(roomDepth(false, 2.98, false), 1.86);
  for (const [type, cell, w] of [
    ['grido', 4, 2.96],
    ['express', 3, 1.76],
    ['grocery', 2, 2.61],
  ]) {
    let far = 0,
      low = 1,
      high = 1;
    const face = (kind, shade, ...points) => {
      for (const [x, y, d, u, v, light = 1] of points) {
        assert.ok([x, y, d, u, v, light].every(Number.isFinite));
        assert.ok(x >= -0.001 && x <= w + 0.001);
        far = Math.max(far, -d);
        low = Math.min(low, light);
        high = Math.max(high, light);
      }
    };
    retailRoom(
      face,
      (x, y, d) => [x, y, d, 0, 0],
      () => {},
      type,
      cell,
      w,
      2.12,
      5,
      true,
      true
    );
    assert.equal(far, roomDepth(type === 'grocery', w, true));
    assert.ok(low < 0.5 && high > 1.2);
  }
});

test('the intermediate lobby plane translates to the WebGL dialect', () => {
  const shader = glslChunk(furnishedLobby);
  assert.match(shader, /inner<hit/);
  assert.doesNotMatch(shader, /vec[234]f|let |var |fragmentInputs\.|uniforms\./);
});
