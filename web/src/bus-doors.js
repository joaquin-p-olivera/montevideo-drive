// Each opening has two opposed leaves. Jambs in metres, front to rear.
export const entrances = {
  diesel: [
    [4.27, 5.53],
    [-4.65, -3.56],
  ],
  electric: [
    [4.21, 5.53],
    [-0.54, 0.54],
    [-5.36, -4.34],
  ],
};
export function busDoors(model) {
  return {
    manual: false,
    lamps: null,
    leaves: entrances[model].map(() => ({ open: false, travel: 0, velocity: 0 })),
  };
}
export function toggleDoor(bus, index) {
  const leaf = bus.doors.leaves[index];
  if (!leaf || !bus.doors.manual) return false;
  leaf.open = !leaf.open;
  return true;
}

// Keep actuator speed across reversals. Brake over the remaining stroke
// and substep on slow frames so the stop positions are exact.
export function stepDoors(bus, dt) {
  const { manual, leaves } = bus.doors;
  const count = Math.ceil(dt * 120);
  for (const [index, leaf] of leaves.entries()) {
    if (!manual) leaf.open = bus.v === 0 && bus.wait < 5.75 - index * 0.12 && bus.wait > 1.45 + index * 0.09;
    const speed = bus.model === 'electric' ? 1.04 : 1.09;
    const acceleration = 6.6;
    for (let i = 0; i < count; i++) {
      const h = dt / count;
      const remaining = Number(leaf.open) - leaf.travel;
      const target =
        Math.sign(remaining) *
        Math.min(leaf.open ? speed : speed * 0.92, Math.sqrt(2 * acceleration * Math.abs(remaining)));
      const rate = leaf.velocity * remaining < 0 ? 28 : acceleration;
      leaf.velocity += Math.max(-rate * h, Math.min(rate * h, target - leaf.velocity));
      leaf.travel += leaf.velocity * h;
      if (leaf.travel <= 0 || leaf.travel >= 1) {
        leaf.travel = Math.max(0, Math.min(1, leaf.travel));
        leaf.velocity = 0;
      }
    }
  }
}

const ease = (x) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
export function doorPose(model, index, side, travel, leafWidth) {
  const [a, b] = entrances[model][index];
  // Seal release, guided rotation, then cushioning near the open stop.
  // The cosine offset keeps the meeting edges apart throughout the arc.
  const electric = model === 'electric';
  const release = electric ? 0.105 : 0.083;
  const swing = Math.max(0, (travel - release) / (1 - release));
  const ramp = 0.19;
  const transition = (t) => (t * t) / (2 * ramp);
  const sweep =
    swing < ramp ? transition(swing) : swing > 1 - ramp ? 1 - ramp - transition(1 - swing) : swing - ramp / 2;
  const angle = (1.537 * sweep) / (1 - ramp);
  const lift = ease(travel / release);
  if (!electric) {
    // The two central edges unseat towards the curb while the jamb ends
    // rotate into the stairwell. Guide the free edges back inside on approach
    // to the stops. Reverse the same path if the driver interrupts the stroke.
    const reach = Math.sin(angle);
    leafWidth ??= (b - a) / 2;
    const tip = 0.035 * lift + 0.09 * reach - 0.175 * reach * reach;
    return {
      x: (side === 1 ? a : b) + side * 0.007 * reach * reach,
      z: 1.244 + tip - leafWidth * reach,
      yaw: -side * angle,
    };
  }
  const inset = 0.049 * lift;
  const arm = 0.066;
  return {
    x: (side === 1 ? a : b) + side * arm * (1 - Math.cos(angle)),
    z: 1.244 - inset - arm * 0.68 * Math.sin(2 * angle),
    yaw: side * angle,
  };
}
