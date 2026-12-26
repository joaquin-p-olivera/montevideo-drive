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
    const speed = bus.model === 'electric' ? 1.1 : 1.15;
    const acceleration = 9;
    for (let i = 0; i < count; i++) {
      const h = dt / count;
      const remaining = Number(leaf.open) - leaf.travel;
      const target =
        Math.sign(remaining) *
        Math.min(leaf.open ? speed : speed * 0.92, Math.sqrt(2 * acceleration * Math.abs(remaining)));
      const rate = leaf.velocity * remaining < 0 ? 22 : acceleration;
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
export function doorPose(model, index, side, travel) {
  const [a, b] = entrances[model][index];
  // A short crank pulls the outer stile inboard before the free edge
  // sweeps towards the aisle. A little overlap keeps the seals seated.
  const swing = Math.max(0, (travel - 0.055) / 0.945);
  const angle = 1.51 * (0.58 * swing + 0.42 * ease(swing));
  return {
    x: (side === 1 ? a : b) + side * 0.057 * (1 - Math.cos(angle)),
    z: 1.244 - 0.04 * ease(travel / 0.23) - 0.021 * Math.sin(2 * angle),
    yaw: side * angle,
  };
}
