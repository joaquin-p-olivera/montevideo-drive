import { createRoute } from './route.mjs';

export const stages = ['S16', 'S17-luz', 'S17-fachadas', 'S17-calles', 'S17'];
export const duration = 15 * 60;

export function options(params) {
  const loadOnly = params.get('stage')?.toLowerCase() === 's17-carga';
  const index = stages.findIndex((s) => s.toLowerCase() === params.get('stage')?.toLowerCase());
  const level = loadOnly ? 0 : index < 0 ? stages.length - 1 : index;
  const omit = new Set((params.get('skip') ?? '').split(','));
  const skipped = ['reflections', 'ao', 'light', 'grade', 'aa', 'detail'].filter((key) => omit.has(key));
  const fixed = params.get('fixed') === '1';
  return {
    level,
    stage: loadOnly ? 'S17-carga' : stages[level],
    fixed,
    ultra: level !== 0,
    stagedLoader: loadOnly || level !== 0,
    effects: level === 4 ? (skipped.length ? 'skip-' + skipped.join('+') : 'all') : 'base',
  };
}

// Replay each direction on the right-hand side of the same measured axis.
// Recomputing the reverse tangent also reverses turns and braking distances.
export function itinerary(data) {
  const routes = [createRoute(data), createRoute({ points: [...data.points].reverse() })];
  return {
    outbound: routes[0],
    leg(number) {
      return routes[(number - 1) % 2];
    },
  };
}

export function advance(route, s, v, dt) {
  const target = Math.min(route.speedLimit(s), Math.sqrt(6 * Math.max(0, route.length - s)));
  const speed = Math.max(v - dt * 4, Math.min(target, v + dt * 3));
  const point = route.sample(s + speed * dt, 1.4);
  return { point, speed: point.s >= route.length ? 0 : speed };
}
