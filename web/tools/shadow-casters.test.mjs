import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { InstanceCuller } from '../src/cull.js';
import { cullShadowCasters } from '../src/shadow-casters.js';
import { buildParkedCars, buildTrees, pruneTrees } from '../src/props.js';
import { buildPalms } from '../src/palms.js';
import { orientParked } from '../src/street-rules.js';
import { loadCarModels, carMaterials } from '../src/cars.js';

function sun(r) {
  const light = new THREE.DirectionalLight();
  Object.assign(light.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 1400 });
  light.shadow.camera.updateProjectionMatrix();
  return light;
}

function aim(light, target, direction) {
  light.target.position.copy(target);
  light.position.copy(target).addScaledVector(direction, 600);
  light.target.updateMatrixWorld();
  light.updateMatrixWorld();
  light.shadow.updateMatrices(light);
  return light.shadow.getFrustum();
}

test('shadow layers select independently, including an edge caster outside the colour view', () => {
  const culler = new InstanceCuller(),
    far = sun(170),
    close = sun(42);
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(4, 2, 2), new THREE.MeshStandardMaterial(), 4);
  mesh.name = 'vehicle-body';
  mesh.castShadow = true;
  mesh.layers.enable(3);
  const coords = [0, 43, 70, 200];
  coords.forEach((x, i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, 0)));
  culler.add(mesh, { fixedDistance: true });
  cullShadowCasters(culler, far, close);
  const others = new THREE.Layers(); // default layer used by all moving actors
  const rain = new THREE.Layers();
  rain.set(3);
  assert.ok(mesh.layers.test(rain) && mesh.layers.test(others));
  assert.equal(mesh.castShadow, false);
  const [large, small] = mesh.children;
  for (const light of [far, close]) {
    assert.ok(light.shadow.camera.layers.test(others));
    for (const proxy of [large, small]) {
      assert.equal(light.shadow.camera.layers.test(proxy.layers), (light === far) === (proxy === large));
      assert.ok(!proxy.layers.test(others) && !proxy.layers.test(rain));
      assert.ok(proxy.castShadow && proxy.frustumCulled);
    }
  }
  const view = new THREE.Vector3(),
    dir = new THREE.Vector3(0, 0, 1);
  large.intersectsFrustum(aim(far, view, dir));
  small.intersectsFrustum(aim(close, view, dir));
  assert.equal(large.count, 3);
  assert.equal(small.count, 2);
  const version = small.instanceMatrix.version;
  small.intersectsFrustum(close.shadow.getFrustum());
  assert.equal(small.instanceMatrix.version, version);
  assert.equal(small.intersectsFrustum(aim(close, view.setX(400), dir)), false);
  small.intersectsFrustum(aim(close, view.setX(200), dir));
  assert.equal(small.count, 1);
  assert.equal(small.instanceMatrix.array[12], 200);
  assert.equal(large.count, 3);
  assert.equal(mesh.count, 4);
});

test('Buceo static shadow submissions fall on both cascades while preserving the camera stream', async (t) => {
  const props = JSON.parse(readFileSync(new URL('../public/assets/props.json', import.meta.url)));
  const saved = {
    location: globalThis.location,
    document: globalThis.document,
    plate: carMaterials.plate.map,
  };
  t.after(() => {
    globalThis.location = saved.location;
    globalThis.document = saved.document;
    carMaterials.plate.map = saved.plate;
  });
  globalThis.location = { search: '' };
  globalThis.document = {
    createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({ addColorStop() {} }) }) }),
  };
  carMaterials.plate.map = new THREE.Texture();
  const foliage = { oak: new THREE.Texture(), ash: new THREE.Texture(), pine: new THREE.Texture() };
  const culler = new InstanceCuller(),
    close = sun(42),
    far = sun(170);
  for (const mesh of [
    ...buildTrees(pruneTrees(props.trees), props.species, { foliage }),
    ...buildPalms(props.palms),
    ...buildParkedCars(orientParked(props.cars, props.network), await loadCarModels(), props.stops),
  ])
    culler.add(mesh);
  cullShadowCasters(culler, far, close);
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 2500);
  const slots = culler.items.filter(({ mesh }) => mesh.children.some((m) => m.userData.shadowOnly));
  const bytes = slots.reduce(
    (sum, { mesh }) => sum + mesh.children.reduce((s, m) => s + m.instanceMatrix.array.byteLength, 0),
    0
  );
  const direction = new THREE.Vector3(0.4, 0.8, 0.3).normalize();
  const totals = [
    { before: 0, after: 0 },
    { before: 0, after: 0 },
  ];
  const m = new THREE.Matrix4(),
    bounds = new THREE.Sphere(),
    seen = new THREE.Matrix4();
  for (const [x, y] of [
    [-20, 97],
    [-68, 162],
    [-142, 262],
  ])
    for (const sign of [1, -1]) {
      camera.position.set(x, 3, -y);
      camera.lookAt(x - sign * 0.6, 3, -y - sign * 0.8);
      camera.updateMatrixWorld();
      culler.update(camera, 0, true);
      const lead = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(60).add(camera.position);
      const clips = [aim(far, lead, direction), aim(close, camera.position, direction)];
      for (const { mesh } of slots) {
        const original = mesh.instanceMatrix.array.slice(0, mesh.count * 16);
        mesh.children.forEach((batch, k) => {
          assert.equal(batch.geometry, mesh.geometry);
          assert.equal(batch.customDepthMaterial, mesh.customDepthMaterial);
          const clip = clips[k];
          assert.equal(batch.intersectsFrustum(clip), batch.count > 0);
          const g = mesh.geometry,
            tris = (g.index?.count ?? g.attributes.position.count) / 3;
          totals[k].before += mesh.count * tris;
          totals[k].after += batch.count * tris;
          // Every skipped rigid caster must be wholly outside the map.
          let next = 0;
          for (let i = 0; i < mesh.count; i++) {
            mesh.getMatrixAt(i, m);
            if (next < batch.count) {
              batch.getMatrixAt(next, seen);
              if (seen.equals(m)) {
                next++;
                continue;
              }
            }
            bounds.copy(g.boundingSphere).applyMatrix4(m);
            assert.ok(!clip.intersectsSphere(bounds), mesh.name);
          }
          assert.equal(next, batch.count);
        });
        assert.deepEqual(mesh.instanceMatrix.array.slice(0, mesh.count * 16), original);
      }
    }
  t.diagnostic(JSON.stringify({ batches: slots.length, bytes, far: totals[0], close: totals[1] }));
  assert.ok(totals[0].after < totals[0].before);
  assert.ok(totals[1].after < totals[1].before / 2);
});
