import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { decodeCity } from '../src/data.js';
import { populate, setPose } from '../src/viability/scene.js';
import { street } from '../src/viability/street.js';

const textures = () => ({
  bark: {
    map: new THREE.Texture(),
    normalMap: new THREE.Texture(),
    roughnessMap: new THREE.Texture(),
    aoMap: new THREE.Texture(),
  },
  foliage: { ash: new THREE.Texture(), oak: new THREE.Texture(), pine: new THREE.Texture() },
});

test('Solano street preserves trees and replays both crowds and traffic independently of warmup', async () => {
  const read = (file) => readFileSync(new URL('../public/assets/' + file, import.meta.url), 'utf8');
  const city = decodeCity(JSON.parse(read('city.json')), read('city.b64.txt'));
  const props = JSON.parse(read('props.json'));
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera();
  populate(scene, city, props.trees, { ortho: null, concrete: null, asphalt: null, bay: null, tiles: null });
  const detail = textures();
  const layer = await street({ scene, city, props, camera }, () => detail);
  const get = (name) => scene.getObjectByName(name);
  assert.equal(get('trunks').count + get('tree-trunks').count, props.trees.length);
  assert.ok(get('tree-trunks').count > 100);
  assert.ok(get('parked-paint').count > 50);
  assert.equal(get('traffic-paint').count, 12);
  assert.equal(get('people-torso').count, 60);
  assert.equal(get('people-torso').instanceMatrix, get('people-head').instanceMatrix);
  const batches = scene.children.filter((o) => o.isInstancedMesh);
  for (const mesh of batches) {
    assert.equal(mesh.material.onBeforeCompile, THREE.Material.prototype.onBeforeCompile);
    assert.ok(!mesh.customDepthMaterial);
  }
  function sample(t) {
    setPose(camera, t);
    layer.update(t);
    for (const mesh of batches) assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
    assert.deepEqual(get('traffic-body').instanceMatrix.array, get('traffic-paint').instanceMatrix.array);
    return batches.map((mesh) => mesh.instanceMatrix.array.slice());
  }
  const start = sample(0);
  const middle = sample(15);
  for (const name of ['traffic-body', 'people-torso']) {
    const index = batches.indexOf(get(name));
    assert.notDeepEqual(start[index], middle[index]);
  }
  sample(30);
  sample(0.2);
  assert.deepEqual(sample(15), middle);
  assert.deepEqual(sample(0), start);
  let disposed = 0;
  detail.bark.normalMap.addEventListener('dispose', () => ++disposed);
  layer.dispose();
  assert.equal(disposed, 1);
});

test('missing scan fails the run instead of silently comparing different materials', async () => {
  await assert.rejects(
    street({}, () => ({ bark: null, foliage: {} })),
    /Faltan texturas/
  );
});
