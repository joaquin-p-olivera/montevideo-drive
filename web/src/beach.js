import * as Geo from './geometry/index.js';
// Bajada a la playa at the foot of Av. Solano Lopez, across the Rambla (IM 2024 orthophoto): a tiled
// path leaves the rambla sidewalk towards the sea and ends in a short flight of red tiled steps
// between low white walls, down to the sand. The DTM has only a smeared dune slope there.
import { toModel } from './model-space.js';
import { exteriorMaterial, PLASTER } from './exterior.js';

const START = [95.4, -54.6]; // outer edge of the rambla sidewalk, local metres
const DIR = [0.491, -0.871]; // towards the beach, square to the rambla
const WIDTH = 5.4,
  PATH = 8.6,
  RUN = 7.4,
  RISE = 0.17;

// Clip each IM segment against the entrance in path coordinates. A single
// segment may span the entire opening with neither endpoint nor midpoint in it.
export function parapetSegments(a, b) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  let enter = 0,
    exit = 1;
  const half = WIDTH / 2 + 0.3;
  for (const [ux, uy, lo, hi] of [
    [...DIR, -3, PATH + 1],
    [-DIR[1], DIR[0], -half, half],
  ]) {
    const start = (a[0] - START[0]) * ux + (a[1] - START[1]) * uy;
    const delta = dx * ux + dy * uy;
    if (Math.abs(delta) < 1e-8) {
      if (start <= lo || start >= hi) return [[a, b]];
      continue;
    }
    const t0 = (lo - start) / delta,
      t1 = (hi - start) / delta;
    enter = Math.max(enter, Math.min(t0, t1));
    exit = Math.min(exit, Math.max(t0, t1));
    if (enter >= exit) return [[a, b]];
  }
  const at = (t) => [a[0] + dx * t, a[1] + dy * t];
  const kept = [];
  if (enter > 0) kept.push([a, at(enter)]);
  if (exit < 1) kept.push([at(exit), b]);
  return kept;
}

export function beachAccess(city, ground) {
  const n = [-DIR[1], DIR[0]];
  const at = (t, o = 0) => [START[0] + DIR[0] * t + n[0] * o, START[1] + DIR[1] * t + n[1] * o];
  if (!ground.inside(...at(PATH + RUN + 2))) return [];
  // sidewalk level where the path starts (nearest sidewalk vertex), sand level below the last step
  const sp = city.arrays.sidewalk_pos;
  let best = Infinity,
    zSide = ground.heightAt(...START);
  for (let i = 0; i < sp.length; i += 3) {
    const d = Math.hypot(sp[i] - START[0], sp[i + 1] - START[1]);
    if (d < best) {
      best = d;
      zSide = sp[i + 2];
    }
  }
  const zTop = zSide - 0.22; // the path falls gently to the steps
  const zSand = ground.heightAt(...at(PATH + RUN + 1.0));
  const steps = Math.max(3, Math.round((zTop - zSand) / RISE));
  const rise = (zTop - zSand) / steps,
    tread = RUN / steps;
  const pathZ = (t) => zSide - 0.02 - (zSide - 0.02 - zTop) * Math.min(1, t / PATH);
  const stairTop = (t) => (t <= PATH ? pathZ(t) : zTop - Math.ceil((t - PATH) / tread) * rise);

  // terrain under the path and the flight sinks below them (the walls hide the cut)
  ground.height = ground.height.slice();
  ground.flags = ground.flags.slice();
  const { nx, ny, cell, w, h } = ground;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const x = (i + 0.5) * cell - w / 2,
        y = h / 2 - (j + 0.5) * cell;
      const dx = x - START[0],
        dy = y - START[1];
      const t = dx * DIR[0] + dy * DIR[1],
        o = dx * n[0] + dy * n[1];
      if (t < 0.5 || t > PATH + RUN + 0.5 || Math.abs(o) > WIDTH / 2 + 1.2) continue;
      const k = j * nx + i;
      ground.height[k] = Math.min(ground.height[k], stairTop(Math.min(t, PATH + RUN)) - 0.25);
    }

  // tiled path: part of the sidewalk mesh, so it gets the same baldosas, aligned with the rambla curb
  const pos = Array.from(city.arrays.sidewalk_pos),
    idx = Array.from(city.arrays.sidewalk_idx);
  const first = pos.length / 3,
    NT = 9,
    NO = 2;
  for (let a = 0; a <= NT; a++)
    for (let b = 0; b <= NO; b++) {
      const t = (PATH * a) / NT,
        o = -WIDTH / 2 + (WIDTH * b) / NO;
      pos.push(...at(t, o), pathZ(t));
    }
  for (let a = 0; a < NT; a++)
    for (let b = 0; b < NO; b++) {
      const p = first + a * (NO + 1) + b,
        q = p + 1,
        r = p + NO + 1,
        s = r + 1;
      idx.push(p, q, r, q, s, r);
    }
  city.arrays.sidewalk_pos = Float32Array.from(pos);
  city.arrays.sidewalk_idx = Uint32Array.from(idx);

  // steps (red tiles), nosings, and the stepped side walls
  const angle = Math.atan2(DIR[1], DIR[0]);
  const q = new Geo.Rotation().setFromAxisAngle(new Geo.Point(0, 1, 0), angle);
  const m = new Geo.Pose();
  const box = Geo.box(1, 1, 1).translate(0, 0.5, 0);
  const treads = new Geo.Batch(box, new Geo.Finish({ color: 0x9c5f50, roughness: 0.88 }), steps);
  const noses = new Geo.Batch(box, new Geo.Finish({ color: 0xc9b9a8, roughness: 0.7 }), steps);
  const wallMat = exteriorMaterial();
  wallMat.color.set(0xe6e2d8);
  const walls = new Geo.Batch(box, wallMat, 2 * (steps + 1));
  // Keep the authored boxes, the on-foot floor and the render cut in the
  // same survey frame. DIR is rounded, so invert the actual basis.
  const norm = DIR[0] ** 2 + DIR[1] ** 2;
  const along = (x, y) => ((x - START[0]) * DIR[0] + (y - START[1]) * DIR[1]) / norm;
  const across = (x, y) => ((x - START[0]) * n[0] + (y - START[1]) * n[1]) / norm;
  const wallWidth = 0.25;
  const wallOffset = WIDTH / 2 + wallWidth / 2;
  const end = PATH + RUN;
  const wallStart = 0.3;
  const half = (end + 0.01 - wallStart) / 2;
  ground.beachStairs = {
    center: at(PATH + RUN / 2),
    radius: Math.hypot(RUN / 2, wallOffset),
    edges: [
      ([x, , z]) => along(x, -z) - PATH,
      ([x, , z]) => end - along(x, -z),
      ([x, , z]) => wallOffset + across(x, -z),
      ([x, , z]) => wallOffset - across(x, -z),
    ],
    floorAt(x, y) {
      const t = along(x, y);
      if (t < PATH || t >= end || Math.abs(across(x, y)) > WIDTH / 2) return;
      const i = Math.floor((t - PATH) / tread);
      return zTop - (i + 1) * rise;
    },
    walls: [-1, 1].map((side) => {
      const [x, y] = at(wallStart + half, side * wallOffset);
      return {
        x,
        y,
        heading: angle,
        half,
        width: wallWidth / 2,
        radius: Math.hypot(half, wallWidth / 2),
      };
    }),
  };
  const finish = [];
  const place = (mesh, i, t0, t1, o, zb, zt, width) => {
    const [x, y] = at((t0 + t1) / 2, o);
    m.compose(toModel(x, y, zb), q, new Geo.Point(t1 - t0, zt - zb, width));
    mesh.setMatrixAt(i, m);
  };
  for (let s = 0; s < steps; s++) {
    const t0 = PATH + s * tread,
      t1 = t0 + tread,
      top = zTop - (s + 1) * rise;
    place(treads, s, t0, t1, 0, zSand - 0.6, top, WIDTH);
    place(noses, s, t0, t0 + 0.06, 0, top - 0.04, top + 0.004, WIDTH - 0.02);
  }
  // walls: a low curb along the path, then one piece per step, 0.55 m above the treads, 0.25 m thick
  let k = 0;
  for (const side of [-1, 1]) {
    const o = side * wallOffset;
    place(walls, k++, wallStart, PATH, o, zTop - 1.0, zTop + 0.3, wallWidth);
    finish.push(PLASTER, 0, 0); // low curb along the path
    for (let s = 0; s < steps; s++) {
      const t0 = PATH + s * tread,
        top = zTop - (s + 1) * rise;
      place(walls, k++, t0 - 0.01, t0 + tread + 0.01, o, zSand - 0.6, top + 0.55, wallWidth);
      finish.push(PLASTER, s * tread, 0);
    }
  }
  walls.geometry = walls.geometry.clone();
  walls.geometry.setAttribute('finishData', new Geo.InstanceData(Float32Array.from(finish), 3));
  for (const mesh of [treads, noses, walls]) {
    mesh.castShadow = mesh.receiveShadow = true;
  }
  treads.name = 'beach-access';
  console.info(
    '[world] beach access: steps',
    steps,
    'rise',
    rise.toFixed(3),
    'from',
    zTop.toFixed(2),
    'to',
    zSand.toFixed(2)
  );
  return [treads, noses, walls];
}
