import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Fleet } from '../src/babylon/fleet.js';
import { playerModel } from '../src/babylon/vehicle-streams.js';
import { vehicleBody } from '../src/vehicle-contact.mjs';
import { bindSedan } from '../src/vehicle-rig.mjs';

const file = new URL('../public/models/buceo/sedan-street.glb', import.meta.url);
const model = playerModel(Uint8Array.from(readFileSync(file)).buffer, 'sedan', true);
const [a, b] = model.axles;
function hubs() {
  return [-a, a].flatMap((x) =>
    [-b, b].map((z) => ({
      position: new Vector3(x, model.running.radius, z),
      rotation: Vector3.Zero(),
      rotationQuaternion: z < 0 ? Quaternion.Identity() : null,
    }))
  );
}

test('V3D taxi and civil variants retain sedan geometry independently of the legacy hatch', () => {
  for (const variant of ['taxi', 'civil']) {
    const rig = bindSedan(variant, hubs());
    assert.deepEqual(rig.dimensions, [4.45, 1.74, 1.47]);
    assert.deepEqual(rig.axles, [1.3, b]);
    assert.equal(rig.radius, 0.31);
    assert.deepEqual(rig.body, vehicleBody(0, 0, 0, 'sedan'));
    assert.equal(rig.body.half * 2, 4.59);
    assert.equal(rig.body.width * 2, 1.78);
  }
  assert.deepEqual(vehicleBody(0, 0, 0, 'taxi'), vehicleBody(0, 0, 0, 'hatch'));
});

test('signed travel and front steering match the rolling Babylon fleet on all four hubs', () => {
  const nodes = hubs();
  const rig = bindSedan('taxi', [...nodes].reverse(), { sharedRim: true });
  const fleet = new Fleet(model, [0xffffff]);
  for (const [distance, steer] of [
    [0, 2],
    [(0.31 * Math.PI) / 2, -1],
    [-0.8, 0.4],
  ]) {
    rig.update(distance, steer);
    fleet.setPose(0, 0, 0, 0, 0, null, 0, 0, distance, Math.min(1, steer) * 0.43);
    fleet.commit();
    nodes.forEach(({ position, rotation, rotationQuaternion }, i) => {
      const q = rotationQuaternion ?? Quaternion.FromEulerVector(rotation);
      const pose = Matrix.Compose(Vector3.One(), q, position);
      pose.m.forEach((v, j) => assert.ok(Math.abs(fleet.wheels.instanceMatrix.array[i * 16 + j] - v) < 1e-6));
    });
    assert.equal(nodes[1].rotation.y, 0);
    assert.equal(nodes[3].rotation.y, Math.min(1, steer) * 0.43);
    assert.equal(nodes[3].rotation.z, -distance / 0.31);
  }
});

test('rejects a missing, duplicated or displaced wheel before accepting a rig', () => {
  const nodes = hubs();
  assert.throws(() => bindSedan('taxi', nodes.slice(1)), /four hubs/);
  assert.throws(() => bindSedan('civil', [...nodes.slice(1), nodes[2]]), /Invalid sedan hub/);
  nodes[1].position.y += 0.01;
  assert.throws(() => bindSedan('civil', nodes), /Invalid sedan hub/);
});

test('individually authored V3D left and right wheels roll together without a mirror flip', () => {
  const nodes = hubs();
  const rig = bindSedan('taxi', nodes);
  rig.update(0.31, 0);
  for (const node of nodes) {
    const q = node.rotationQuaternion ?? Quaternion.FromEulerVector(node.rotation);
    assert.ok(Math.abs(q.z + Math.sin(0.5)) < 1e-6);
    assert.equal(Math.abs(q.y), 0);
  }
});
