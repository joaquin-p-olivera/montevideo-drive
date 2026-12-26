// Longitudinal jambs in metres, front to rear. The leaves fold inward.
export const entrances = {
  diesel: [
    [4.27, 5.53],
    [-4.65, -3.56],
  ],
  electric: [
    [4.21, 5.53],
    [-0.66, 0.66],
    [-5.53, -4.19],
  ],
};

export function busDoors(model) {
  return { manual: false, lamps: null, leaves: entrances[model].map(() => ({ open: false, travel: 0 })) };
}

export function toggleDoor(bus, index) {
  const leaf = bus.doors.leaves[index];
  if (!leaf || !bus.doors.manual) return false;
  leaf.open = !leaf.open;
  return true;
}

export function stepDoors(bus, dt) {
  const { manual, leaves } = bus.doors;
  for (const [index, leaf] of leaves.entries()) {
    if (!manual) leaf.open = bus.v === 0 && bus.wait < 5.75 - index * 0.12 && bus.wait > 1.45 + index * 0.09;
    if (leaf.open) leaf.travel = Math.min(1, leaf.travel + dt / 1.12);
    else leaf.travel = Math.max(0, leaf.travel - dt / 1.28);
  }
}
