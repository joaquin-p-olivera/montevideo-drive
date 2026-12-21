import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { Traffic } from '../src/traffic.js';
import { buildCarModel } from '../src/carmodels.js';
import { decodeCity, Ground } from '../src/data.js';

function clip(camera) {
  camera.updateMatrixWorld();
  return new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  );
}

const sedan = buildCarModel('sedan');
sedan.far = buildCarModel('sedan', false);

test('live vehicle batches keep separate visibility for mirrors, colour, normals and shadows', () => {
  const sim = new Traffic(
    [
      {
        pts: [
          [0, 0, 0],
          [200, 0, 0],
        ],
        width: 7,
        major: true,
        lane: 2,
        direction: 'both',
      },
    ],
    { sedan },
    null,
    2,
    { heightAt: () => 0 },
    [],
    false
  );
  const fleet = sim.fleets.get('sedan');
  const eye = new THREE.Vector3(0, 1, 0);
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 6000);
  camera.position.copy(eye);
  const forward = clip(camera);
  camera.rotation.y = Math.PI;
  const mirror = clip(camera);
  const light = new THREE.OrthographicCamera(-42, 42, 42, -42, 1, 800);
  light.position.set(0, 300, 0);
  light.lookAt(0, 0, 0);
  const shadow = clip(light);
  function place(y1, y2) {
    fleet.setPose(0, 0, y1, 0, 0, eye, 0, 0);
    fleet.setPose(1, 0, y2, 0, 0, eye, 0, 0);
    fleet.commit();
  }
  place(-21, -18);
  for (const m of sim.meshes) {
    assert.ok(m.frustumCulled);
    assert.ok(!m.intersectsFrustum(forward));
    assert.equal(m.intersectsFrustum(mirror), m.count > 0);
    if (m.castShadow) assert.equal(m.intersectsFrustum(shadow), m.count > 0);
    assert.ok(!m.intersectsFrustum(forward));
  }
  // The second car enters view in the same batch. Its first slot is hidden.
  place(-21, 18);
  for (const m of sim.meshes) assert.equal(m.intersectsFrustum(forward), m.count > 0);
  // A previously visible car switches LOD. Ignore its stale near slot.
  place(-21, 90);
  for (const m of sim.meshes) {
    assert.equal(m.intersectsFrustum(forward), fleet.batches[1].fleet.meshes.includes(m));
    if (m.castShadow) assert.equal(m.intersectsFrustum(shadow), !m.intersectsFrustum(forward));
  }
});

test('Solano in both directions skips offscreen traffic batches with no clipped parts', (t) => {
  const read = (file) => readFileSync(new URL('../public/assets/' + file, import.meta.url), 'utf8');
  const ground = new Ground(decodeCity(JSON.parse(read('city.json')), read('city.b64.txt')));
  const props = JSON.parse(read('props.json'));
  const models = { sedan };
  for (const [k, type] of Object.entries({
    suv: 'suv',
    van: 'van',
    truck: 'pickup',
    taxi: 'hatch',
    hatch: 'hatch',
    wagon: 'wagon',
  })) {
    models[k] = buildCarModel(type);
    models[k].far = buildCarModel(type, false);
  }
  const sim = new Traffic(props.network, models, null, 12, ground, [], false);
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 6000);
  const pose = new THREE.Matrix4();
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
      const frustum = clip(camera);
      sim.update(0.016, 0, camera.position);
      for (const m of sim.meshes) {
        if (!m.count) continue;
        const g = m.geometry;
        const n = ((g.index || g.attributes.position).count * m.count) / 3;
        draws++;
        triangles += n;
        if (m.intersectsFrustum(frustum)) continue;
        skipped++;
        saved += n;
        // An independent separating plane must exclude every vertex of
        // each rejected instance, even when their centres straddle the view.
        for (let i = 0; i < m.count; i++) {
          m.getMatrixAt(i, pose);
          const p = new THREE.Vector3(),
            pos = g.attributes.position;
          assert.ok(
            frustum.planes.some((plane) => {
              for (let j = 0; j < pos.count; j++) {
                p.fromBufferAttribute(pos, j).applyMatrix4(pose);
                if (plane.distanceToPoint(p) >= 0) return false;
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
