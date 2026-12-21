import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { horizon, roofGrid, canopy } from './bake-sky.mjs';
import { unpackSky, bakedSky, staticSky } from '../src/baked-sky.js';
import { loadCity } from '../src/data.js';
import { lightBlock } from '../src/block-light.js';

const side = 41,
  mid = 20 * side + 20;
const grid = { nx: side, cell: 1 },
  level = new Float32Array(side * side);
const sample = (roofs) => horizon(side, side, roofs, level, grid).slice(mid * 4, mid * 4 + 4);
const roofs = level.slice();
assert.deepEqual([...sample(roofs)], [0, 0, 0, 0]);
for (let y = 0; y < side; y++) roofs[y * side + 22] = 14;
const [down, up, sky] = sample(roofs);
assert.ok(down > up && up > 0 && !sky);
for (let x = 0; x < side; x++) roofs[22 * side + x] = 14;
assert.ok(sample(roofs)[0] > down);
const top = roofGrid({
  size: [4, 4],
  arrays: { roof_pos: [-2, 2, 5, 2, 2, 9, -2, -2, 5], roof_idx: [0, 1, 2] },
});
assert.equal(top[0], 5.5);
assert.equal(top[15], 0);
const grove = new Uint8Array(side * side * 4);
canopy(grove, side, side, [
  [0, 8, 0, 8, 3, 'Tipa'],
  [0, -8, 0, 8, 3, 'Ejemplar seco'],
]);
assert.ok(grove[4 * (mid - 8 * side) + 3] > 0);
assert.equal(grove[4 * (mid + 8 * side) + 3], 0);
globalThis.fetch = async (url) => new Response(await readFile(new URL(url, import.meta.url)));
const city = await loadCity('../public/assets');
const raw = gunzipSync(await readFile(new URL('../public/assets/sky-access.bin', import.meta.url)));
assert.ok(city.bakedSky);
// Rebuild the canopy plane to catch a stale props export as well as stale roofs.
const inventory = JSON.parse(await readFile(new URL('../public/assets/props.json', import.meta.url), 'utf8'));
const [width, height] = city.size;
const check = new Uint8Array(width * height * 4);
canopy(check, width, height, inventory.trees);
for (let i = 0; i < width * height; i++) {
  if (raw[16 + 3 * width * height + i] !== Math.round((check[4 * i + 3] * 63) / 255))
    assert.fail('Tree canopy has changed. Run node tools/bake-sky.mjs');
}
const normalFetch = globalThis.fetch;
globalThis.fetch = (url) =>
  url.includes('sky-access.bin') ? new Response(null, { status: 404 }) : normalFetch(url);
assert.equal((await loadCity('../public/assets')).bakedSky, undefined);
globalThis.fetch = normalFetch;
assert.equal(unpackSky(city, raw.subarray(0, raw.length - 1)), null);
raw[12] ^= 1;
assert.equal(unpackSky(city, raw), null);
const stored = bakedSky(city),
  live = bakedSky(city, true);
assert.equal(stored, bakedSky({ ...city }));
let sheltered = 0;
for (let k = 0; k < stored.image.data.length; k += 4) {
  const t = live.image.data;
  assert.ok(t[k] >= t[k + 1] && t[k + 1] >= t[k + 2]);
  assert.ok(stored.image.data[k] >= t[k]);
  if (stored.image.data[k] > t[k]) sheltered++;
}
assert.ok(sheltered > 0);
const mat = new THREE.MeshStandardMaterial();
staticSky(mat, city);
const compile = () => {
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  mat.onBeforeCompile(shader);
  return shader;
};
assert.equal(compile().uniforms.horizonBake.value, stored);
lightBlock(mat, { blockSky: { value: live } }, 'matte');
const ultra = compile();
assert.equal(ultra.uniforms.blockSky.value, live);
assert.ok(!ultra.fragmentShader.includes('horizonBake'));
console.log(
  'Sky field orientation, enclosure, tree cells, stale inputs and single shading pass OK',
  sheltered
);

// A second shop plane must retain the block reflection as the active
// planar mirror changes, without feeding back into the probe or cars.
const { shopGlass } = await import('../src/shop-glass.js');
const { shopReflections } = await import('../src/shop-reflections.js');
const shop = shopGlass([{ width: 3, height: 2, angle: 0, position: [0, 1, 0], tint: 0xffffff }], {
  value: 0,
});
shopReflections(new THREE.Scene(), new THREE.PerspectiveCamera(), shop, []);
assert.ok(shop.material.userData.planarShop);
lightBlock(shop.material, {}, 'shop');
const shopShader = { ...THREE.ShaderLib.standard, uniforms: {} };
shop.material.onBeforeCompile(shopShader);
const code = shopShader.fragmentShader;
assert.ok(code.includes('float planarCoverage=0.'));
assert.ok(code.includes('(1.-planarCoverage)*.74'));
assert.equal(code.split('textureLod(blockReflection').length, 2);
assert.equal(code.split('texture2D(reflectionMap').length, 2);
for (const kind of ['paint', 'glass', 'wall', 'panel', 'window']) {
  const m = new THREE.MeshStandardMaterial(),
    shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  lightBlock(m, {}, kind);
  m.onBeforeCompile(shader);
  assert.equal(
    shader.fragmentShader.includes('#define ARCHITECTURAL_GLASS'),
    !['paint', 'glass'].includes(kind)
  );
}
