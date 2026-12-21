// Repair DTM cells where a roof leaked into the bare-earth model next to the street.
//
// The 2024 LiDAR DTM keeps some roof returns at the foot of buildings that the IM footprints miss
// (or that our building mesh leaves out): the sidewalk then sits 2-4 m above the road at exactly the
// height of the neighbouring roof. Signature used here: a cell with no building, close to a road,
// well above that road, and level with a roof within a few metres. Those cells are lowered to the
// road grade plus a curb, and the sidewalk/curb meshes and props standing on them follow.

const LEAK_MIN = 1.2; // metres above the road before a cell is suspicious
const ROAD_REACH = 9; // cells (2 m) searched from the nearest road vertex
const ROOF_REACH = 4; // cells searched for a roof at the same height
const CURB = 0.15;

function roadField(city, ground) {
  const { nx, ny } = ground,
    n = nx * ny;
  const ref = new Float32Array(n).fill(NaN),
    dist = new Int16Array(n).fill(-1);
  const sum = new Float32Array(n),
    cnt = new Uint16Array(n);
  const pos = city.arrays.road_pos;
  for (let i = 0; i < pos.length; i += 3) {
    const k = ground.index(pos[i], pos[i + 1]);
    if (k >= 0) {
      sum[k] += pos[i + 2];
      cnt[k]++;
    }
  }
  let queue = [];
  for (let k = 0; k < n; k++)
    if (cnt[k]) {
      ref[k] = sum[k] / cnt[k];
      dist[k] = 0;
      queue.push(k);
    }
  for (let d = 1; d <= ROAD_REACH && queue.length; d++) {
    const next = [];
    for (const k of queue) {
      const i = k % nx,
        j = (k - i) / nx;
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const a = i + di,
          b = j + dj;
        if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
        const q = b * nx + a;
        if (dist[q] >= 0) continue;
        dist[q] = d;
        ref[q] = ref[k];
        next.push(q);
      }
    }
    queue = next;
  }
  return { ref, dist };
}

export function findLeaks(city, ground, { requireRoof = true, reach = ROAD_REACH } = {}) {
  const { nx, ny } = ground;
  const { ref, dist } = roadField(city, ground);
  const H = ground.height,
    R = ground.roofTop;
  const leaks = new Map(); // cell -> repaired height
  for (let k = 0; k < H.length; k++) {
    if (R[k] || dist[k] < 1 || dist[k] > reach) continue;
    const above = H[k] - ref[k];
    if (!(above > LEAK_MIN) || above > 8) continue;
    // same level as a roof close by?
    const i = k % nx,
      j = (k - i) / nx;
    let roof = false;
    for (let dj = -ROOF_REACH; dj <= ROOF_REACH && !roof; dj++)
      for (let di = -ROOF_REACH; di <= ROOF_REACH; di++) {
        const a = i + di,
          b = j + dj;
        if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
        const t = R[b * nx + a];
        if (t && H[k] > t - 1.6 && H[k] < t + 0.4) {
          roof = true;
          break;
        }
      }
    if (!roof && requireRoof) continue;
    leaks.set(k, ref[k] + CURB + 0.02 * Math.min(dist[k] * ground.cell, 6));
  }
  return leaks;
}

function lowerProps(props, ground, before) {
  const fix = (x, y, z) => {
    const k = ground.index(x, y);
    if (k < 0 || !before.has(k)) return z;
    const g = ground.heightAt(x, y);
    return z > g + 0.4 ? g : z;
  };
  const arrays = [
    props.trees,
    props.palms,
    props.lamps,
    props.containers,
    props.stops,
    props.cars,
    props.houses?.gates,
    props.houses?.garages,
  ];
  for (const list of arrays) for (const it of list || []) it[2] = fix(it[0], it[1], it[2]);
  for (const f of props.houses?.fences || []) {
    f[2] = fix(f[0], f[1], f[2]);
    f[5] = fix(f[3], f[4], f[5]);
  }
  for (const list of Object.values(props.furniture || {}))
    for (const it of list) it.z = fix(it.x, it.y, it.z);
  for (const w of props.walkways || []) for (const p of w) p[2] = fix(p[0], p[1], p[2]);
}

// Lower leaked cells in place; returns the number of cells repaired.
export function repairLeakedGround(city, ground, props) {
  const leaks = findLeaks(city, ground);
  if (!leaks.size) return 0;
  const old = new Map();
  ground.height = ground.height.slice();
  for (const [k, h] of leaks) {
    old.set(k, ground.height[k]);
    ground.height[k] = Math.min(ground.height[k], h);
  }
  // Sidewalk and curb vertices that sat on the leak drop by the same amount (the curb bottom on the
  // road side is already right and stays).
  for (const key of ['sidewalk_pos', 'curb_pos']) {
    const p = (city.arrays[key] = city.arrays[key].slice());
    for (let i = 0; i < p.length; i += 3) {
      const k = ground.index(p[i], p[i + 1]);
      if (k < 0 || !old.has(k)) continue;
      const g = ground.heightAt(p[i], p[i + 1]);
      if (p[i + 2] > g + 0.4)
        p[i + 2] -= Math.max(0, Math.min(old.get(k) - ground.height[k], p[i + 2] - g - 0.03));
    }
  }
  if (props) lowerProps(props, ground, old);
  console.info('[ground] repaired leaked cells', leaks.size);
  return leaks.size;
}

// Rasterize a triangle mesh (local x, y, z) onto the ground grid: z at every covered cell centre.
function rasterHeights(pos, idx, ground) {
  const { nx, ny, cell, w, h } = ground;
  const out = new Float32Array(nx * ny).fill(NaN);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3,
      b = idx[t + 1] * 3,
      c = idx[t + 2] * 3;
    const xs = [pos[a], pos[b], pos[c]],
      ys = [pos[a + 1], pos[b + 1], pos[c + 1]];
    const i0 = Math.max(0, Math.floor((Math.min(...xs) + w / 2) / cell - 0.5)),
      i1 = Math.min(nx - 1, Math.ceil((Math.max(...xs) + w / 2) / cell - 0.5));
    const j0 = Math.max(0, Math.floor((h / 2 - Math.max(...ys)) / cell - 0.5)),
      j1 = Math.min(ny - 1, Math.ceil((h / 2 - Math.min(...ys)) / cell - 0.5));
    const d = (ys[1] - ys[2]) * (xs[0] - xs[2]) + (xs[2] - xs[1]) * (ys[0] - ys[2]);
    if (Math.abs(d) < 1e-9) continue;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const x = (i + 0.5) * cell - w / 2,
          y = h / 2 - (j + 0.5) * cell;
        const l0 = ((ys[1] - ys[2]) * (x - xs[2]) + (xs[2] - xs[1]) * (y - ys[2])) / d;
        const l1 = ((ys[2] - ys[0]) * (x - xs[2]) + (xs[0] - xs[2]) * (y - ys[2])) / d;
        const l2 = 1 - l0 - l1;
        if (l0 < -1e-6 || l1 < -1e-6 || l2 < -1e-6) continue;
        out[j * nx + i] = l0 * pos[a + 2] + l1 * pos[b + 2] + l2 * pos[c + 2];
      }
  }
  return out;
}

// Grow a field outwards by `steps` cells (4-neighbours), copying the nearest value.
function grow(field, ground, steps) {
  const { nx, ny } = ground;
  const dist = new Int8Array(field.length).fill(-1);
  let front = [];
  for (let k = 0; k < field.length; k++)
    if (!Number.isNaN(field[k])) {
      dist[k] = 0;
      front.push(k);
    }
  const val = field.slice();
  for (let s = 1; s <= steps; s++) {
    const next = [];
    for (const k of front) {
      const i = k % nx,
        j = (k - i) / nx;
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const a = i + di,
          b = j + dj;
        if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
        const q = b * nx + a;
        if (dist[q] >= 0) continue;
        dist[q] = s;
        val[q] = val[k];
        next.push(q);
      }
    }
    front = next;
  }
  return { val, dist };
}

// Narrow strips between the back of a sidewalk and a facade (setbacks, entrances, the foot of walls)
// come out of the DTM as bumps smeared with roof pixels of the orthophoto. Where a building stands
// within 6 m of the sidewalk, bring that ground to the sidewalk level (up to 35 cm above it) and pave it.
export function flattenSetbacks(city, ground) {
  const sw = rasterHeights(city.arrays.sidewalk_pos, city.arrays.sidewalk_idx, ground);
  const { val: ref, dist: swDist } = grow(sw, ground, 3);
  const roofSeed = new Float32Array(ground.height.length).fill(NaN);
  for (let k = 0; k < roofSeed.length; k++) if (ground.roofTop[k]) roofSeed[k] = 1;
  const { dist: roofDist } = grow(roofSeed, ground, 3);
  // never touch the carriageway: road cells and their immediate neighbours keep their DTM and sink
  const road = rasterHeights(city.arrays.road_pos, city.arrays.road_idx, ground);
  if (city.arrays.road_concrete_idx) {
    // concrete carriageways share road_pos
    const concrete = rasterHeights(city.arrays.road_pos, city.arrays.road_concrete_idx, ground);
    for (let k = 0; k < road.length; k++) if (!Number.isNaN(concrete[k])) road[k] = concrete[k];
  }
  const { dist: roadDist } = grow(road, ground, 1);
  ground.height = ground.height.slice();
  ground.flags = ground.flags.slice();
  let n = 0;
  for (let k = 0; k < ground.height.length; k++) {
    if (ground.roofTop[k] || swDist[k] < 1 || roofDist[k] < 1 || roadDist[k] >= 0) continue;
    const h = ground.height[k],
      r = ref[k];
    if (h > r + 0.8) continue; // a real raised yard or podium: left for a retaining wall
    const fixed = Math.min(Math.max(h, r - 0.1), r + 0.35);
    if (fixed !== h) n++;
    ground.height[k] = fixed;
    ground.flags[k] |= 4 | 8; // 8: paved whatever the photo shows (roof lean, crowns)
    // no sidewalk mesh covers a setback: it must not be sunk below the paving like a sidewalk cell
    if (Number.isNaN(sw[k])) ground.flags[k] &= ~1;
  }
  // The DTM rises into every footprint (wall bases, eaves); the terrain vertex on the footprint edge
  // then lifts a ramp against the facade. Pull edge cells down to their lowest open neighbour (walls
  // reach 1.5 m below their base, see buildBuildings, so no slit opens under them).
  const { nx, ny } = ground,
    H = ground.height,
    R = ground.roofTop;
  const edge = [];
  for (let k = 0; k < H.length; k++) {
    if (!R[k]) continue;
    const i = k % nx,
      j = (k - i) / nx;
    let low = Infinity;
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const a = i + di,
        b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
      const q = b * nx + a;
      if (!R[q]) low = Math.min(low, H[q]);
    }
    if (low < H[k] - 0.05) edge.push([k, low + 0.05]);
  }
  for (const [k, h] of edge) H[k] = h;
  console.info('[ground] setback cells levelled', n);
  return n;
}
