import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { climates, exposure, filmLUT, coastalSky } from '../src/weather.js';
import { rainMirror, roadUniforms } from '../src/rain.js';
import { urbanLight } from '../src/urban-light.js';

for (const [name, width] of [
  ['aggregate', 4096],
  ['drainage', 2048],
]) {
  const data = await readFile(new URL('../public/textures/' + name + '.ktx2', import.meta.url));
  assert.equal(data.toString('ascii', 1, 7), 'KTX 20');
  assert.equal(data.readUInt32LE(20), width);
  assert.equal(data.readUInt32LE(24), width);
  assert.equal(data.readUInt32LE(40), 1 + Math.log2(width));
}
const lut = filmLUT().image.data;
assert.deepEqual([...lut.slice(0, 4)], [0, 0, 0, 255]);
assert.deepEqual([...lut.slice(-4)], [255, 255, 255, 255]);
const neutralStep = 4 * (17 * 17 + 17 + 1);
for (let i = 1; i < 17; i++)
  for (let k = 0; k < 3; k++) assert.ok(lut[i * neutralStep + k] >= lut[(i - 1) * neutralStep + k]);
const eye = new THREE.Vector3(0, 2, 0),
  sun = new THREE.Vector3(0, 1, 0);
const shaded = exposure({ roofAt: () => 20 }, eye, sun, 0.1, 1);
const edge = exposure({ roofAt: (x) => (x > 0 ? 20 : 0) }, eye, sun, 0.1, 1);
assert.ok(Math.abs(edge - 1 - 0.25 * (shaded - 1)) < 1e-6);
assert.ok(shaded > 1 && shaded < 1.32);
assert.ok(exposure({ roofAt: () => 0 }, eye, sun, 0.1, shaded) < shaded);
assert.ok(climates.cloudy.sun < climates.wet.sun && climates.wet.sun < climates.clear.sun);
const camera = new THREE.PerspectiveCamera();
const road = new THREE.Mesh();
road.material.userData.pavement = true;
const mirror = rainMirror(new THREE.Scene(), camera, { heightAt: () => 0 }, [road]);
assert.ok(!road.layers.isEnabled(3));
mirror(null);
assert.equal(roadUniforms.uMirrorWeight.value, 0);
roadUniforms.uWet.value = 1;
camera.position.y = 60;
mirror(null);
assert.equal(roadUniforms.uMirrorWeight.value, 0);
const fx = urbanLight(camera, {}, new URLSearchParams('taa=1&blur=2'));
assert.equal(fx.passes.length, 3);
assert.equal(fx.passes[2].uniforms.shutter.value, 1);
assert.equal(fx.passes[2].uniforms.valid, fx.passes[0].uniforms.valid);
console.log('KTX2 mip chains, LUT, adaptation, mirror exclusions and shutter OK');

const sky = new Sky();
coastalSky(sky);
for (const token of [
  'mat2(1.62',
  'float wisps',
  'float cirrus',
  'float overhang',
  'sunColor * shade * relief',
])
  assert.ok(sky.material.fragmentShader.includes(token), 'Ultra cloud shader missing ' + token);
