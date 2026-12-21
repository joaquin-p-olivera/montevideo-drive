import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { decodeCity } from '../src/data.js';
import { populate } from '../src/viability/scene.js';
import { facades } from '../src/viability/facades.js';

function context() {
  const scene = new THREE.Scene();
  const maps = {};
  for (const k of ['ortho', 'bay', 'asphalt', 'concrete', 'tiles', 'plasterNormal'])
    maps[k] = new THREE.Texture();
  return { scene, maps };
}

test('instanced fronts on the Buceo route share three batches and use a separate plaster UV channel', async () => {
  const read = (name) => readFileSync(new URL('../public/assets/' + name, import.meta.url), 'utf8');
  const city = decodeCity(JSON.parse(read('city.json')), read('city.b64.txt'));
  const { scene, maps } = context();
  populate(scene, city, [], maps);
  const wall = scene.getObjectByName('wall');
  const { position } = wall.geometry.attributes;
  const before = position.array.slice();
  await facades({ scene, city, maps });
  assert.deepEqual(position.array, before);
  assert.equal(wall.material.normalMap, maps.plasterNormal);
  assert.equal(maps.plasterNormal.channel, 1);
  for (const k of ['uv1', 'tangent', 'color']) {
    const a = wall.geometry.attributes[k];
    assert.equal(a.count, position.count);
    assert.ok(a.array.every(Number.isFinite));
  }
  const batches = scene.children.filter((o) => o.name.startsWith('viability-'));
  assert.equal(batches.length, 3);
  for (const batch of batches) {
    assert.ok(batch.isInstancedMesh && batch.count > 100);
    assert.ok(batch.material.isMeshStandardMaterial);
    assert.ok(batch.instanceMatrix.array.every(Number.isFinite));
    assert.ok(batch.instanceColor.array.every(Number.isFinite));
  }
});

test('glass leaves the shop floor to stage E and balcony slabs project out from the same wall', async () => {
  const { scene, maps } = context();
  const p = new Float32Array([0, 50, 0, 7, 50, 0, 7, 50, 7, 0, 50, 0, 7, 50, 7, 0, 50, 7]);
  const city = {
    buildings: [[0, 7, 0.3, 1, 2, 0, 0.7, 0.6, 0.5, 3, 3.6, 1]],
    arrays: {
      wall_pos: p,
      wall_bld: new Uint16Array(6),
      wall_front: new Uint8Array(6).fill(1),
      wall_u: [0, 7, 7, 0, 7, 0],
    },
  };
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p.slice(), 3));
  g.rotateX(-Math.PI / 2);
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(12), 2));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(18), 3));
  const wall = new THREE.Mesh(g, new THREE.MeshStandardMaterial());
  wall.name = 'wall';
  scene.add(wall);
  await facades({ scene, city, maps });
  const windows = scene.getObjectByName('viability-windows');
  assert.equal(windows.count, 2);
  windows.computeBoundingBox();
  assert.ok(windows.boundingBox.min.y >= 3.6);
  assert.ok(windows.boundingBox.min.z > -50);
  const slabs = scene.getObjectByName('viability-concrete');
  slabs.computeBoundingBox();
  assert.ok(slabs.boundingBox.max.z > -49);
  assert.ok(slabs.boundingBox.min.y > 3.4);
});
