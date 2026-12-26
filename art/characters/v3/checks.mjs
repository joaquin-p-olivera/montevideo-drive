import { pauseRoute, hz } from './path.mjs';
import { bake } from './movement.mjs';
import { contactDelta } from '../v2/motion.mjs';

export function verify(person, track) {
  const rows = [];
  for (const [name, path] of [
    ['route', track],
    ['A', pauseRoute(person.length, 0)],
    ['B', pauseRoute(person.length, 1)],
  ]) {
    const { offsets } = bake(person, path, true);
    for (const rate of [30, 60]) {
      let last,
        width = 0,
        peak = 0,
        total = 0;
      const step = hz / rate;
      for (let i = 0; i < path.length; i += step) {
        const state = path[i];
        const pts = person.points(state);
        const [dx, dz] = offsets[i];
        if (name !== 'route') width = Math.max(width, person.sweep(state, dz));
        for (const p of pts) {
          p[0] += dx;
          p[2] += dz;
        }
        if (last) {
          const slip = 1000 * Math.hypot(contactDelta(last, pts), contactDelta(last, pts, 2));
          peak = Math.max(peak, slip);
          total += slip;
        }
        last = pts;
      }
      rows.push({ name, rate, mean: (total * step) / (path.length - 1), peak, width });
    }
  }
  return rows;
}
