import { vehicleBody, vehicleContact } from '../vehicle-contact.mjs';

// Municipal east/north metres, counterclockwise from the southern tip.
// Share the surveyed contour with the curb renderer. The north side is
// slightly concave, so a convex hull would eat into the circulating lane.
export const outline = [
  [-223.06, -194.16],
  [-212.94, -184.96],
  [-215.65, -183.85],
  [-218.93, -181.63],
  [-220.08, -186.46],
];
export const center = [-218, -186.5];

const sedan = vehicleBody(0, 0, 0);
const radius = Math.max(...outline.map(([x, y]) => Math.hypot(x - center[0], y - center[1])));
const fan = outline.map((a, i) => {
  const points = [a, outline[(i + 1) % outline.length], center];
  const axes = points.map(([x, y], j) => {
    const [u, v] = points[(j + 1) % 3];
    const d = Math.hypot(u - x, v - y);
    return [(y - v) / d, (u - x) / d];
  });
  return { points, axes };
});

// Test the full bumper and flanks against each triangle, including when
// the tip lies entirely inside the body. Normals point into the obstacle.
export function splitterContact(x, y, heading, shape = sedan) {
  if (x > -210 && x < -197 && y > -193 && y < -179) {
    for (const post of posts) {
      const hit = vehicleContact(x, y, heading, post, shape);
      if (hit) return { nx: hit.nx, ny: hit.ny };
    }
  }
  if ((x - center[0]) ** 2 + (y - center[1]) ** 2 > (radius + shape.radius) ** 2) return null;
  const c = Math.cos(heading),
    s = Math.sin(heading);
  for (const { points, axes } of fan) {
    let depth = Infinity,
      nx,
      ny;
    function overlaps(ax, ay) {
      const reach = shape.half * Math.abs(ax * c + ay * s) + shape.width * Math.abs(ay * c - ax * s);
      let lo = Infinity,
        hi = -Infinity;
      for (const [u, v] of points) {
        const p = (u - x) * ax + (v - y) * ay;
        lo = Math.min(lo, p);
        hi = Math.max(hi, p);
      }
      const overlap = Math.min(reach - lo, reach + hi);
      if (overlap <= 1e-9) return false;
      if (overlap < depth) {
        depth = overlap;
        const sign = lo + hi < 0 ? -1 : 1;
        nx = sign * ax;
        ny = sign * ay;
      }
      return true;
    }
    if (overlaps(c, s) && overlaps(-s, c) && axes.every(([u, v]) => overlaps(u, v))) return { nx, ny };
  }
  return null;
}

// Short concrete posts beyond the yield sign, estimated from the street
// reference. Their centers follow the outside of the surveyed pavement.
export const posts = Array.from({ length: 4 }, (_, i) => ({
  x: -204.96 + 1.04 * i,
  y: -187.16 + 1.04 * i,
  heading: Math.PI / 4,
  half: 0.13,
  width: 0.13,
  radius: Math.SQRT2 * 0.13,
}));
