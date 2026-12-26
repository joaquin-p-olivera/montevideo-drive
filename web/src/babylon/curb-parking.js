import { streetRules } from '../street-rules.js';

// Player-requested curb restrictions for the game, not city-wide legal data.
const clearAvenues = new Set([
  'AV GRAL RIVERA',
  'AV MCAL FRANCISCO SOLANO LOPEZ',
  'BV JOSE BATLLE Y ORDONEZ',
]);
const normalize = (name) => (name ?? '').normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().trim();

// Test the space beside the whole parked vehicle on the same road triangles
// used for wheel contact. The width includes clearance for a passing van.
export const clearWidth = 3.1;
export function fitsPassage(body, right, roadAt) {
  const c = Math.cos(body.heading),
    s = Math.sin(body.heading);
  for (const length of [-body.half, 0, body.half]) {
    const x = body.x + length * c,
      y = body.y + length * s;
    for (const across of [
      -body.width,
      0,
      body.width,
      body.width + 1,
      body.width + 2,
      body.width + clearWidth,
    ]) {
      if (!Number.isFinite(roadAt(x - right * across * s, y + right * across * c))) return false;
    }
  }
  return true;
}

// Project nearby parked bodies onto the candidate's axes. Two parallel rows
// can each leave enough asphalt on their own yet jointly block the lane.
function pinchesPassage(body, other) {
  const x = other.x - body.x,
    y = other.y - body.y;
  const reach = body.radius + other.radius + clearWidth;
  if (x * x + y * y > reach * reach) return false;
  const c = Math.cos(body.heading),
    s = Math.sin(body.heading);
  const dot = Math.abs(Math.cos(body.heading - other.heading));
  const cross = Math.abs(Math.sin(body.heading - other.heading));
  const along = Math.abs(x * c + y * s);
  if (along >= body.half + dot * other.half + cross * other.width) return false;
  const gap = Math.abs(y * c - x * s) - body.width - dot * other.width - cross * other.half;
  return gap < clearWidth;
}

// Project against the complete survey. Traffic can omit dead ends and
// segments without signed directions, but they still own their curb space.
export function curbPolicy(network) {
  const spans = [];
  const axes = new Map();
  for (const street of network) {
    const a = street.pts[0],
      b = street.pts.at(-1);
    if (!a || !street.name) continue;
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const rank =
      Math.hypot(dx, dy) + (street.direction === 'forward' || street.direction === 'reverse' ? 1e6 : 0);
    if (rank > (axes.get(street.name)?.rank ?? 0)) {
      const sign = street.direction === 'reverse' ? -1 : 1;
      axes.set(street.name, { dx: dx * sign, dy: dy * sign, rank });
    }
  }
  for (const street of network) {
    const { direction, name } = streetRules(street);
    const banned = clearAvenues.has(normalize(name));
    const directed = direction === 'forward' || direction === 'reverse';
    // The legacy export lacks lane counts. Use a conservative single row
    // on narrow unresolved streets without assigning a legal travel direction.
    const single = directed
      ? street.lanes != null
        ? Number(street.lanes) === 1
        : street.width <= 8.6
      : direction === 'unknown' && street.width <= 8 && !street.two_way;
    const axis = axes.get(name);
    for (let i = 1; i < street.pts.length; i++) {
      const [x, y] = street.pts[i - 1],
        [u, v] = street.pts[i];
      const length = Math.hypot(u - x, v - y);
      if (length < 0.1) continue;
      const dx = (u - x) / length,
        dy = (v - y) / length;
      // For an unknown direction choose the same physical side even if
      // successive blocks were digitised in opposite orders.
      const aligned = axis ? axis.dx * dx + axis.dy * dy : Math.abs(dx) > Math.abs(dy) ? dx : dy;
      const sign = directed ? (direction === 'forward' ? 1 : -1) : aligned >= 0 ? 1 : -1;
      spans.push({ x, y, dx, dy, length, banned, directed, single, sign });
    }
  }
  return (body, accepted, roadAt) => {
    let best,
      distance = Infinity;
    for (const p of spans) {
      const x = body.x - p.x,
        y = body.y - p.y;
      const along = Math.min(p.length, Math.max(0, x * p.dx + y * p.dy));
      const d = (x - along * p.dx) ** 2 + (y - along * p.dy) ** 2;
      if (d < distance) {
        distance = d;
        best = p;
      }
    }
    if (!best) return true;
    if (best.banned) return false;
    if (accepted.some((car) => pinchesPassage(body, car))) return false;
    const { x, y, dx, dy, sign, directed } = best;
    const side = sign * ((body.x - x) * dy - (body.y - y) * dx);
    const dot = sign * (dx * Math.cos(body.heading) + dy * Math.sin(body.heading));
    if (!best.single) return !roadAt || fitsPassage(body, Math.sign(side * dot) || 1, roadAt);
    if (side <= body.width || Math.abs(dot) < 0.93 || (directed && dot < 0)) return false;
    if (accepted.some((car) => (body.x - car.x) ** 2 + (body.y - car.y) ** 2 < 9 ** 2)) return false;
    return fitsPassage(body, Math.sign(dot), roadAt);
  };
}
