import { Quaternion } from '@babylonjs/core/Maths/math.vector.js';
import { CAR_TYPES, carContact } from './carmodels.js';
import { vehicleBody } from './vehicle-contact.mjs';

// Each wheel is authored with the outer rim on +Z, then instanced on both
// sides. Yaw and roll are radians. Distance is signed travel in metres.
export function wheelYaw(axle, side, steering) {
  return (axle > 0 ? steering : 0) + (side < 0 ? Math.PI : 0);
}

export function wheelRoll(side, distance, radius) {
  return (-side * distance) / radius;
}

// Bind four local wheel pivots after GLB import, regardless of node order.
// The caller provides unscaled chassis-local nodes, +X forward, Y=0 on
// pavement. Assign the rotation to a hub parent, preserving rim mesh transforms.
export function bindSedan(variant, hubs, { sharedRim = false } = {}) {
  if (variant !== 'civil' && variant !== 'taxi') throw Error('Expected a V3D sedan');
  const { L, W, H, r } = CAR_TYPES.sedan;
  const { axles } = carContact(CAR_TYPES.sedan);
  const [a, b] = axles;
  const occupied = new Set();
  if (hubs.length !== 4) throw Error('Expected four hubs');
  const wheels = hubs.map((node) => {
    const { x, y, z } = node.position;
    const side = Math.sign(z);
    const corner = Math.sign(x) + '/' + side;
    if (
      occupied.has(corner) ||
      !(Math.abs(Math.abs(x) - a) <= 0.005 && Math.abs(y - r) <= 0.005 && Math.abs(Math.abs(z) - b) <= 0.005)
    )
      throw Error('Invalid sedan hub ' + corner);
    occupied.add(corner);
    return { node, axle: x, side };
  });
  return {
    variant,
    // The legacy taxi identifier maps to a hatchback. Both new liveries
    // share the sedan footprint and the same steering and wheel placement.
    shape: 'sedan',
    body: vehicleBody(0, 0, 0, 'sedan'),
    dimensions: [L, W, H],
    axles,
    radius: r,
    update(distance, steer) {
      const steering = Math.max(-1, Math.min(1, steer)) * 0.43;
      for (const { node, axle, side } of wheels) {
        // V3D authors four handed meshes. Only the legacy fleet mirrors
        // its single right-hand rim on the opposite side.
        const orientation = sharedRim ? side : 1;
        const yaw = wheelYaw(axle, orientation, steering);
        const roll = wheelRoll(orientation, distance, r);
        if (node.rotationQuaternion)
          Quaternion.RotationYawPitchRollToRef(yaw, 0, roll, node.rotationQuaternion);
        else node.rotation.set(0, yaw, roll);
      }
    },
  };
}
