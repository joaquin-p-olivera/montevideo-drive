import { vehicleBody } from '../../src/vehicle-contact.mjs';

export function randomSource(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

// Read snapshots only. Never submit speculative positions to the solver.
export async function snapshots() {
  const { drive, sim } = await import('../s19-budget-scene.mjs');
  const old = Math.random,
    groups = new Map();
  try {
    for (const [level, size] of [
      [1, 60],
      [2, 100],
      [3, 150],
    ]) {
      Math.random = randomSource(71);
      sim.reset();
      const state = drive.state(),
        samples = [];
      for (let i = 0; i < 32; i++) {
        sim.update(i ? 1 / 30 : 0, state, level, { hour: 12 });
        const bodies = sim.traffic.cars.map(({ body }) => ({ ...body }));
        if (bodies.length !== size) throw Error('Unexpected population');
        const q = i % 2 ? state : bodies[i];
        samples.push([q.x, q.y, q.heading, vehicleBody(q.x, q.y, q.heading, 'sedan'), bodies]);
      }
      groups.set(size, samples);
    }
    // Scale control: tile real poses, translating each extra district.
    for (const size of [1000, 4000]) {
      groups.set(
        size,
        groups.get(150).map(([x, y, h, shape, source]) => [
          x,
          y,
          h,
          shape,
          Array.from({ length: size }, (_, i) => {
            const b = source[i % source.length];
            return { ...b, x: b.x + 3000 * Math.floor(i / source.length) };
          }),
        ])
      );
    }
    return groups;
  } finally {
    Math.random = old;
  }
}
