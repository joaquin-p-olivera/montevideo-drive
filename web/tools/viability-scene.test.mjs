import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { decodeCity } from '../src/data.js';
import { createScene, populate, setPose } from '../src/viability/scene.js';

test('camera follows Solano López and does not depend on previous render count', () => {
  const camera = new THREE.PerspectiveCamera();
  function pose(t) {
    setPose(camera, t);
    return [...camera.position, ...camera.quaternion];
  }
  const start = pose(0);
  const middle = pose(15);
  const finish = pose(30);
  assert.ok(start[0] > 50 && Math.abs(start[2]) < 1);
  assert.ok(middle[0] < -65 && middle[2] < -150);
  assert.ok(finish[0] < -185 && finish[2] < -320);
  for (let i = 1; i < 17; ++i) pose(i / 2);
  assert.deepEqual(pose(15), middle);
  assert.deepEqual(pose(0), start);
  assert.deepEqual(pose(31), finish);
});

test('Buceo uses both street surfaces, instanced trees and the same orthophoto on roofs and ground', () => {
  const read = (file) => readFileSync(new URL('../public/assets/' + file, import.meta.url), 'utf8');
  const city = decodeCity(JSON.parse(read('city.json')), read('city.b64.txt'));
  const { trees } = JSON.parse(read('props.json'));
  const scene = new THREE.Scene();
  const maps = {
    ortho: new THREE.Texture(),
    bay: new THREE.Texture(),
    asphalt: new THREE.Texture(),
    concrete: new THREE.Texture(),
    tiles: new THREE.Texture(),
  };
  populate(scene, city, trees, maps);
  const get = (name) => scene.getObjectByName(name);
  for (const key of ['roof', 'road', 'road_concrete', 'sidewalk', 'curb']) {
    assert.equal(get(key).geometry.index.count, city.arrays[key + '_idx'].length);
  }
  assert.equal(get('wall').geometry.attributes.position.count, city.arrays.wall_bld.length);
  assert.equal(get('mark').geometry.attributes.position.count, city.arrays.mark_col.length);
  assert.equal(get('terrain').geometry.attributes.position.count, city.arrays.height.length);
  assert.equal(get('terrain').material.map, maps.ortho);
  assert.equal(get('roof').material.map, maps.ortho);
  assert.equal(get('trunks').count, trees.length);
  assert.equal(get('crowns').count, trees.length);
  scene.traverse((o) => {
    if (!o.isMesh) return;
    assert.ok(o.geometry.attributes.position.array.every(Number.isFinite));
    if (o.material.map) assert.ok(o.geometry.attributes.uv.array.every(Number.isFinite));
  });
});

test('an unexpected backend cannot silently run as WebGL 2', async () => {
  await assert.rejects(createScene({ backend: 'unknown' }), /Motor desconocido/);
});
