import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { setPose } from '../src/viability/scene.js';
import { sectors } from '../src/viability/sectors.js';
import { sceneBudget } from '../src/viability/memory.mjs';

test('Buceo furniture reaches a repeatable plateau over 15 minutes of virtual route time', async () => {
  const props = JSON.parse(readFileSync(new URL('../public/assets/props.json', import.meta.url)));
  const camera = new THREE.PerspectiveCamera(),
    scene = new THREE.Scene();
  const stream = await sectors({ scene, camera, props });
  let materials = 0,
    geometries = 0;
  scene.addEventListener('childadded', ({ child }) => {
    child.material.addEventListener('dispose', () => materials++);
    child.geometry.addEventListener('dispose', () => geometries++);
  });
  let baseline;
  for (let lap = 0; lap < 30; lap++) {
    let lastLoads = 0;
    for (let n = 0; n < 900; n++) {
      setPose(camera, n / 30);
      stream.update(n / 30);
      const s = stream.stats();
      assert.equal(s.wraps, lap);
      assert.equal(s.loads - s.unloads, s.active);
      assert.ok(s.peakCells <= s.maxCells && s.peakBytes <= s.byteLimit);
      assert.equal(s.skipped, 0);
      if (lastLoads !== s.loads) {
        assert.equal(scene.children.length, s.active);
        assert.equal(sceneBudget(scene).geometryBytes, s.bytes);
        lastLoads = s.loads;
      }
    }
    const s = stream.stats();
    assert.ok(s.unloads > 0 && s.bytes > 0);
    const footprint = [s.peakCells, s.peakBytes, s.bytes, ...scene.children.map((m) => m.name).sort()];
    baseline ??= footprint;
    assert.deepEqual(footprint, baseline);
  }
  stream.dispose();
  stream.dispose();
  stream.update(0);
  const s = stream.stats();
  assert.equal(s.active + s.bytes + scene.children.length, 0);
  assert.equal(s.loads, s.unloads);
  assert.equal(materials, s.unloads);
  assert.equal(geometries, s.unloads);
});

test('negative cell coordinates, repeated poses and teleports preserve unrelated objects', async () => {
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera();
  const unrelated = new THREE.Group();
  scene.add(unrelated);
  const props = { lamps: [[-128.1, 129, 10, 0]], containers: [] };
  const stream = await sectors({ scene, camera, props });
  stream.update(0);
  assert.equal(stream.stats().active, 0);
  camera.position.set(-128.1, 12, -129);
  stream.update(1);
  const mesh = scene.getObjectByName('furniture/-2,1');
  mesh.geometry.computeBoundingBox();
  assert.ok(mesh.geometry.boundingBox.containsPoint(new THREE.Vector3(-128.1, 10, -129)));
  stream.update(2);
  assert.equal(stream.stats().loads, 1);
  camera.position.set(500, 15, 600);
  stream.update(3);
  assert.deepEqual(scene.children, [unrelated]);
  assert.equal(stream.stats().bytes, 0);
  stream.dispose();
});

test('a cell over the per-cell budget is reported without allocation', async () => {
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera();
  const props = { lamps: [], containers: Array(100).fill([0, 0, 0, 0]) };
  const stream = await sectors({ scene, camera, props });
  stream.update(0);
  assert.equal(stream.stats().skipped, 1);
  assert.equal(stream.stats().peakBytes, 0);
  assert.equal(scene.children.length, 0);
  stream.dispose();
});
