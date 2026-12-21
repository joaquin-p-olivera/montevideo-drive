import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { buildCarModel, CAR_TYPES } from '../src/carmodels.js';
import { InstanceCuller } from '../src/cull.js';
import { decodeCity, Ground } from '../src/data.js';
import { optimizeParkedCars } from '../src/parked-detail.js';
import { buildParkedCars } from '../src/props.js';
import { orientParked } from '../src/street-rules.js';

function clip(camera) {
  camera.updateMatrixWorld();
  return new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  );
}

test('shadow margin cars remain available to other cameras and vanish on repack', () => {
  const culler = new InstanceCuller();
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 100);
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(4, 2, 2), new THREE.MeshStandardMaterial(), 2);
  mesh.name = 'vehicle-body';
  mesh.userData.instanceLOD = { near: true, distance: 48 };
  mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0, 10));
  mesh.setMatrixAt(1, new THREE.Matrix4().makeTranslation(0, 0, -50));
  culler.add(mesh);
  const front = clip(camera);
  culler.update(camera, 0, true);
  assert.equal(mesh.count, 1);
  assert.ok(mesh.frustumCulled);
  assert.ok(!mesh.intersectsFrustum(front));
  camera.rotation.y = Math.PI;
  const mirror = clip(camera);
  assert.ok(mesh.intersectsFrustum(mirror));
  assert.ok(!mesh.intersectsFrustum(front));
  camera.position.z = -20;
  camera.rotation.y = 0;
  camera.updateMatrixWorld();
  culler.update(camera, 0, true);
  assert.equal(mesh.count, 1);
  assert.ok(mesh.intersectsFrustum(front));
  assert.ok(!mesh.intersectsFrustum(mirror));
});

test('parked cars on Solano skip only fully offscreen batches in both directions', (t) => {
  const read = (file) => readFileSync(new URL('../public/assets/' + file, import.meta.url), 'utf8');
  const ground = new Ground(decodeCity(JSON.parse(read('city.json')), read('city.b64.txt')));
  const props = JSON.parse(read('props.json'));
  const models = {};
  for (const type of Object.keys(CAR_TYPES)) {
    const model = buildCarModel(type);
    model.far = buildCarModel(type, false);
    models[type === 'pickup' ? 'truck' : type] = model;
  }
  const meshes = buildParkedCars(
    orientParked(props.cars, props.network),
    optimizeParkedCars(models),
    props.stops,
    ground
  );
  const culler = new InstanceCuller();
  for (const mesh of meshes) culler.add(mesh);
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 6000);
  const pose = new THREE.Matrix4(),
    point = new THREE.Vector3();
  let draws = 0,
    skipped = 0,
    triangles = 0,
    saved = 0;
  for (const dir of [1, -1])
    for (const [x, y] of [
      [-20.05, 97.16],
      [-68.02, 161.62],
      [-142.39, 261.55],
    ]) {
      camera.position.set(x, ground.heightAt(x, y) + 2, -y);
      camera.lookAt(x - dir * 0.6, camera.position.y, -y - dir * 0.8);
      const view = clip(camera);
      culler.update(camera, 0, true);
      for (const mesh of meshes) {
        if (!mesh.count) continue;
        const g = mesh.geometry,
          vertices = g.attributes.position;
        const n = ((g.index ?? vertices).count * mesh.count) / 3;
        draws++;
        triangles += n;
        if (!mesh.frustumCulled || mesh.intersectsFrustum(view)) continue;
        skipped++;
        saved += n;
        // Check every rejected slot against the vertices, independently of bounds.
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, pose);
          assert.ok(
            view.planes.some((plane) => {
              for (let j = 0; j < vertices.count; j++) {
                point.fromBufferAttribute(vertices, j).applyMatrix4(pose);
                if (plane.distanceToPoint(point) >= 0) return false;
              }
              return true;
            })
          );
        }
      }
    }
  t.diagnostic(JSON.stringify({ draws, skipped, triangles, saved }));
  assert.ok(skipped > 0 && skipped < draws && saved > 0);
});
