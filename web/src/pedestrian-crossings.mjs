import { roadSampler } from './wheel-contact.js';

// Mirror the terrain triangles where the municipal sidewalk mesh has gaps.
// The road and sidewalk meshes sit above a sunken terrain grid.
function terrainAt(g, x, y) {
  const u = (x + g.w / 2) / g.cell - 0.5,
    v = (g.h / 2 - y) / g.cell - 0.5;
  const i = Math.floor(u),
    j = Math.floor(v);
  const a = j * g.nx + i,
    b = a + 1,
    c = a + g.nx,
    d = c + 1;
  const height = (k) => g.height[k] - (g.flags[k] & 1 ? g.sink : 0);
  const s = u - i,
    t = v - j;
  return s + t <= 1
    ? height(a) * (1 - s - t) + height(b) * s + height(c) * t
    : height(d) * (s + t - 1) + height(c) * (1 - s) + height(b) * (1 - t);
}

// pipeline/street_details.py: midblock_signals emits opposing posts 3 m
// upstream of the dashed crossing, 0.9 m beyond each curb. Use the source
// posts, before the rendering pass moves their masts to fit the road mesh.
export function crossingPaths(signals, ground, arrays) {
  const pairs = new Map(),
    paths = [];
  for (const [x, y, , heading, group] of signals) {
    if (group < 1000) continue;
    const c = Math.cos(heading),
      s = Math.sin(heading);
    if (!pairs.has(group)) pairs.set(group, []);
    pairs.get(group).push({ x: x - 3 * c, y: y - 3 * s, c, s });
  }
  // Solano north of Rivera. The two dashed boundaries in mark_pos lie
  // 8.6 and 11.4 m along this arm from the junction of roads 79/81/83/85.
  // The opposite signal is on a different arm, so do not pair the posts.
  const north = signals.find(([x, y, , , group]) => group === 34 && Math.hypot(x + 111.07, y - 209.56) < 0.5);
  if (north) {
    const c = Math.cos(north[3]),
      s = Math.sin(north[3]);
    const gate = (side) => ({ x: -97.92 + 10 * c - side * s, y: 201.6 + 10 * s + side * c, c, s });
    pairs.set(34, [gate(-7.25), gate(6.75)]);
  }
  if (!pairs.size) return paths;
  // Don't build a second city-wide spatial index for these short approaches.
  const { sidewalk_pos: vertices, sidewalk_idx: faces } = arrays;
  const nearby = [];
  for (const posts of pairs.values())
    for (const post of posts) {
      for (let i = 0; i < (faces?.length ?? 0); i += 3) {
        const a = faces[i] * 3,
          b = faces[i + 1] * 3,
          c = faces[i + 2] * 3;
        if (
          Math.min(vertices[a], vertices[b], vertices[c]) > post.x + 12 ||
          Math.max(vertices[a], vertices[b], vertices[c]) < post.x - 12 ||
          Math.min(vertices[a + 1], vertices[b + 1], vertices[c + 1]) > post.y + 12 ||
          Math.max(vertices[a + 1], vertices[b + 1], vertices[c + 1]) < post.y - 12
        )
          continue;
        nearby.push(faces[i], faces[i + 1], faces[i + 2]);
      }
    }
  const sidewalk = roadSampler({ road_pos: vertices, road_idx: nearby });
  const point = (x, y) => [x, y, ground.roadAt(x, y) ?? sidewalk(x, y) ?? terrainAt(ground, x, y)];
  for (const [group, posts] of pairs) {
    if (posts.length !== 2) continue;
    const [a, b] = posts;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 4 || length > 30 || (group !== 34 && a.c * b.c + a.s * b.s > -0.95)) continue;
    const dir = [(b.x - a.x) / length, (b.y - a.y) / length];
    // Each walker approaches on foot, waits behind the curb and exits
    // along the other side. Sample elevations only at map load.
    const approach = (p) =>
      Array.from({ length: 11 }, (_, i) => point(p.x - p.c * i - p.s * 1.1, p.y - p.s * i + p.c * 1.1));
    // Both approaches on Solano continue north, away from the junction.
    const alongSolano = (p) =>
      Array.from({ length: 10 }, (_, i) => point(p.x + p.c * (i + 1), p.y + p.s * (i + 1)));
    const walk = group === 34 ? alongSolano : approach;
    const pts = walk(a).reverse();
    const start = pts.length;
    const steps = Math.ceil(length / 0.5);
    for (let i = 0; i <= steps; i++) {
      const d = (length * i) / steps;
      pts.push(point(a.x + dir[0] * d, a.y + dir[1] * d));
    }
    const end = pts.length - 1;
    pts.push(...walk(b));
    if (
      group === 34 &&
      pts.some(
        ([x, y], i) => (i <= start || i >= end) && (ground.roadAt(x, y) != null || sidewalk(x, y) == null)
      )
    )
      continue;
    paths.push({ pts, group, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dir, length, start, end });
  }
  return paths;
}

export const sidewalkSeconds = 1.8;

function reach(speed, seconds, shape) {
  return (Math.abs(speed) + 2) * seconds + shape.radius + 1;
}

// Rebuild after traffic moves, once per pedestrian step. Indexing just the
// east axis avoids a 2D search per walker. Columns wrap every 2048 m, so
// aliases can only add candidates. The existing swept test remains final.
const stripWidth = 32;
const stripCount = 64;
const strip = (x) => Math.floor(x / stripWidth);
const mask = stripCount - 1;

export class SidewalkIndex {
  columns = Array.from({ length: stripCount }, () => []);

  rebuild(cars) {
    for (const bucket of this.columns) bucket.length = 0;
    for (const car of cars) {
      const b = car.body;
      if (!b) continue;
      // Round outwards by a metre at strip boundaries. Fall back to the
      // complete scan for out-of-domain poses or very long sweeps.
      const span = reach(car.v, sidewalkSeconds, b) + 1;
      if (!(Math.abs(b.x) < 1e9 && span > 0 && span < 512)) return null;
      const end = strip(b.x + span);
      for (let i = strip(b.x - span); i <= end; i++) this.columns[i & mask].push(car);
    }
    return this;
  }

  candidates(x) {
    return this.columns[strip(x) & mask];
  }
}

// Intersect the walker's projected motion with the vehicle's oriented
// footprint, in the vehicle frame. Signed speed also handles reversing.
function conflict(x, y, vx, vy, seconds, pos, heading, speed, shape) {
  const dx = x - pos.x,
    dy = y - pos.y;
  const range = reach(speed, seconds, shape);
  if (Math.abs(dx) > range || Math.abs(dy) > range) return false;
  const c = Math.cos(heading),
    s = Math.sin(heading);
  const along = dx * c + dy * s,
    across = dy * c - dx * s;
  const half = shape.half + 0.45,
    width = shape.width + 0.45;
  let enter = 0,
    exit = seconds;
  const lateral = vy * c - vx * s;
  if (Math.abs(lateral) < 1e-6) {
    if (Math.abs(across) > width) return false;
  } else {
    const a = (-width - across) / lateral,
      b = (width - across) / lateral;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (enter > exit) return false;
  }
  const forward = vx * c + vy * s - speed;
  const first = along + forward * enter,
    last = along + forward * exit;
  if (Math.min(first, last) > half || Math.max(first, last) < -half) return false;
  // If already in the lane, let the pedestrian move clear of it.
  return !(Math.abs(across) <= width && across * lateral > 0);
}

export function vehicleAhead(traffic, x, y, vx, vy, seconds, index) {
  const player = traffic.player;
  if (
    player?.mesh.visible &&
    conflict(x, y, vx, vy, seconds, player.pos, player.heading, player.v, player.vehicleShape)
  )
    return true;
  // Waiting at a marked crossing can require a much longer lookahead.
  const cars = index && seconds === sidewalkSeconds ? index.candidates(x) : traffic.cars;
  for (const car of cars) {
    const b = car.body;
    if (b && conflict(x, y, vx, vy, seconds, b, b.heading, car.v, b)) return true;
  }
  return false;
}
