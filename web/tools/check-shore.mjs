import { coastalCover, duneCover, promenadeEdge } from '../src/coastal-cover.js';
import { grassHeight } from '../src/verge-grass.js';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { Ground, loadCity } from '../src/data.js';
import { shoreField, seaGrid, scheduleSea, softenBeach } from '../src/shore.js';

globalThis.fetch = async (path) => new Response(await readFile(new URL(path, import.meta.url)));
const ground = new Ground(await loadCity('../public/assets'));
for (const [x, y] of [
  [163, -35],
  [40, -20],
  [4, -3],
]) {
  assert.equal(coastalCover(x, y), 1);
  assert.ok(Number.isFinite(grassHeight(ground, x, y)));
}
for (const [x, y] of [
  [95, -55],
  [72, -68],
  [113, -25],
]) {
  assert.equal(grassHeight(ground, x, y), null);
}
assert.equal(coastalCover(160, -88), 0);
assert.equal(coastalCover(160, -44), 0.5);
assert.equal(coastalCover(-89, 191), null);
assert.equal(coastalCover(550, -300), null);
for (let x = 90; x < 180; x += 2)
  for (let y = -88; y < 0; y += 2) {
    const w = coastalCover(x, y),
      dune = duneCover(x, y);
    if (w === 0 || w === 1 || w === null) assert.equal(dune, w);
    else assert.ok(dune >= 0 && dune <= 1 && Math.abs(dune - w) <= 0.25);
  }
const { rambla } = JSON.parse(await readFile(new URL('../public/assets/props.json', import.meta.url)));
assert.equal(promenadeEdge(rambla.edge, 600), null);
assert.equal(promenadeEdge(undefined, 40), null);
for (const [x, y] of [
  [71, -71],
  [127, -37],
  [163, -15],
]) {
  assert.ok(ground.flags[ground.index(x, y)] & 4);
  assert.ok(y < promenadeEdge(rambla.edge, x));
  assert.equal(coastalCover(x, y), 1);
}
const field = shoreField(ground);
const sample = (x, y) => field.map.image.data[ground.index(x, y)];
assert.equal(sample(129, -117), 0);
assert.ok(sample(136, -128) > 0 && sample(136, -128) < sample(143, -139));
assert.equal(sample(180, -200), 255);
const grid = seaGrid(ground.w, field.north, field.south);
assert.ok(grid.index.count / 3 < 100000);
assert.ok(grid.attributes.position.array.every(Number.isFinite));
for (let k = 0; k < ground.height.length; k++)
  if (ground.height[k] < -0.05)
    assert.ok(ground.h / 2 - Math.floor(k / ground.nx) * ground.cell <= field.north);

const camera = new THREE.PerspectiveCamera(68, 1.9, 0.1, 4000);
camera.position.set(0, 15, -175);
let rendered = 0;
const water = new THREE.Mesh();
water.onBeforeRender = () => rendered++;
water.material.uniforms = { time: { value: 0 } };
scheduleSea(water, field);
function look(z) {
  camera.lookAt(0, 12, z);
  camera.updateMatrixWorld();
  water.userData.updateVisibility(camera);
  return water.visible;
}
// Solano towards Rivera at 16:9 used to intersect all six frustum
// planes despite all four far corners pointing away from the water.
for (const aspect of [1, 16 / 9, 864 / 422]) {
  const inland = new THREE.PerspectiveCamera(60, aspect, 0.3, 6000);
  inland.position.set(-80, ground.heightAt(-80, 179) + 1.55, -179);
  inland.lookAt(-90, ground.heightAt(-90, 191) + 4.6, -191);
  inland.updateMatrixWorld();
  water.userData.updateVisibility(inland);
  assert.ok(!water.visible);
  inland.lookAt(-80, 0, 130);
  inland.updateMatrixWorld();
  water.userData.updateVisibility(inland);
  assert.ok(water.visible);
}
assert.ok(!look(-300));
assert.ok(look(200));
const scene = new THREE.Scene(),
  draw = () => water.onBeforeRender(null, scene, camera);
draw();
draw();
assert.equal(rendered, 1);
water.material.uniforms.time.value = 0.12;
draw();
scene.environment = new THREE.Texture();
draw();
camera.position.x += 1;
look(200);
draw();
assert.equal(rendered, 4);
console.log('Shore mask, mesh budget, frustum and mirror refresh OK');

const heights = ground.height.slice();
const pos = new Float32Array(heights.length * 3);
for (let i = 0; i < heights.length; i++) pos[3 * i + 1] = heights[i];
softenBeach(pos, ground);
assert.deepEqual(ground.height, heights);
let repaired = 0;
for (let i = 0; i < heights.length; i++) {
  if (heights[i] === pos[3 * i + 1]) continue;
  assert.equal(ground.flags[i] & 13, 0);
  assert.ok(heights[i] <= 0.76 && Number.isFinite(pos[3 * i + 1]));
  repaired++;
}
assert.ok(repaired > 0);
