import * as Geo from './geometry/index.js';
import { toModel } from './model-space.js';
function seededRandom(seed) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

export function coastLines(city, ground) {
  const [W, H] = city.size;
  const scan = (x) => {
    // shoreline: first land cell walking north from the southern border
    for (let y = -H / 2 + 1; y < H / 2; y += 2) if (ground.heightAt(x, y) >= -0.3) return y;
    return -H / 2 - 50;
  };
  return { west: scan(-W / 2 + 1), east: scan(W / 2 - 1) };
}

function isSeaOutside(city, coast, x, y) {
  const [W] = city.size;
  const t = Geo.scalar.clamp((x + W / 2) / W, 0, 1);
  return y < coast.west * (1 - t) + coast.east * t + 3;
}

// Continue the last surveyed shoreline into a low point, then turn it
// inland before the next headland. This is scenery outside the survey.
// Keep the fixed inland samples under the perimeter building foundations.
export function easternBank(distance, along, elevation) {
  const rise = (scale) => 1 - Math.exp(-((distance / scale) ** 2));
  const tip = (distance / 65) * Math.exp(1 - distance / 65);
  const inlet = rise(150) * (0.5 + 0.5 * Math.cos((distance - 260) / 88));
  const inland = along + 28 * tip - 56 * inlet;
  const beach = 0.054 * inland;
  const ridge = 1.6 + 2.3 * tip + 0.6 * Math.sin(distance / 59);
  const t = Geo.scalar.clamp((along - 46) / 74, 0, 1);
  const blend = t * t * (3 - 2 * t);
  const z = Math.min(beach, ridge) * (1 - blend) + elevation * blend;
  return { z: Math.max(-4, z), sand: inland < 32 };
}

export function buildSurroundings(city, ground) {
  const coast = coastLines(city, ground);
  console.info('[world] coast west/east y', coast.west.toFixed(0), coast.east.toFixed(0));
  const [W, H] = city.size;
  const ext = 2600,
    step = 40,
    n = Math.round((ext * 2) / step) + 1;
  // Put a grid column on the actual eastern boundary. A straddling
  // triangle otherwise links a dry ridge to the submerged inner skirt.
  const edge = Math.ceil((W / 2 + ext) / step);
  const pos = new Float32Array(n * n * 3),
    col = new Float32Array(n * n * 3);
  const land = new Geo.Pigment(0x56664a),
    sand = new Geo.Pigment(0xc2b08c);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = i === edge ? W / 2 : -ext + i * step,
        y = -ext + j * step,
        k = (j * n + i) * 3;
      const inner = Math.abs(x) < W / 2 - 2 && Math.abs(y) < H / 2 - 2;
      const hb = ground.heightAt(x, y);
      const isSea = ground.inside(x, y) ? hb < -0.3 : isSeaOutside(city, coast, x, y);
      let z = inner ? -30 : isSea ? -4 : Math.max(hb, 1.5) - 0.6;
      let beach = false;
      const along = y - coast.east;
      if (i === edge) {
        // Follow the district height down to the foreshore. The last
        // 10 m grid uses a 0.95 m skirt under the high-detail survey.
        z = hb - 0.95;
        beach = along < 32;
      } else if (x > W / 2 && along < 120) {
        const bank = easternBank(x - W / 2, along, Math.max(hb, 1.5) - 0.6);
        z = bank.z;
        beach = bank.sand;
      } else if (!inner && !isSea && !ground.inside(x, y)) {
        // ramp down to the shore instead of a cliff
        let d = 0;
        while (d < 120 && !isSeaOutside(city, coast, x, y - d)) d += 10;
        if (d < 120) {
          z = Math.min(z, -1 + (d / 120) * (z + 1));
          beach = d < 40;
        }
      }
      pos.set([x, z, -y], k);
      const c = isSea || beach ? sand : land;
      col.set([c.r, c.g, c.b], k);
    }
  const idx = [];
  for (let j = 0; j < n - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i,
        b = a + 1,
        c = a + n,
        d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  const g = new Geo.Streams();
  g.setAttribute('position', new Geo.Attribute(pos, 3));
  g.setAttribute('color', new Geo.Attribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new Geo.Part(g, new Geo.Finish({ vertexColors: true, roughness: 1 }));
  mesh.receiveShadow = true;
  return mesh;
}

// Dominant street-grid angle from wall directions (mod 90 degrees).
function dominantAngle(wallPos) {
  let sx = 0,
    sy = 0;
  for (let i = 0; i < wallPos.length; i += 9) {
    const dx = wallPos[i + 3] - wallPos[i],
      dy = wallPos[i + 4] - wallPos[i + 1];
    const len = Math.hypot(dx, dy);
    if (len < 0.5) continue;
    const a = Math.atan2(dy, dx) * 4;
    sx += Math.cos(a) * len;
    sy += Math.sin(a) * len;
  }
  return Math.atan2(sy, sx) / 4;
}

export function buildFillerCity(city, ground) {
  const [W, H] = city.size;
  const coast = coastLines(city, ground);
  const angle = dominantAngle(city.arrays.wall_pos);
  const rnd = seededRandom(21);
  const block = 86,
    ca = Math.cos(angle),
    sa = Math.sin(angle);
  const boxes = [];
  for (let gx = -16; gx <= 16; gx++)
    for (let gy = -16; gy <= 16; gy++) {
      for (let k = 0; k < 6; k++) {
        const u = gx * block + 10 + rnd() * (block - 30),
          v = gy * block + 10 + rnd() * (block - 30);
        const x = u * ca - v * sa,
          y = u * sa + v * ca;
        const dist = Math.hypot(x, y);
        if (dist > 1500) continue;
        if (Math.abs(x) < W / 2 + 25 && Math.abs(y) < H / 2 + 25) continue;
        const hb = Math.max(ground.heightAt(x, y), 1.5);
        if (isSeaOutside(city, coast, x, y - 120)) continue; // keep the rambla strip free
        const tall = rnd() < 0.08;
        boxes.push({
          x,
          y,
          z: hb - 0.6,
          w: 12 + rnd() * 16,
          d: 12 + rnd() * 18,
          h: tall ? 28 + rnd() * 35 : 6 + rnd() * 12,
          shade: 0.5 + rnd() * 0.25,
        });
      }
    }
  const geo = Geo.box(1, 1, 1).translate(0, 0.5, 0);
  const mat = new Geo.Finish({ color: 0xe8dccb, roughness: 0.9 });
  const mesh = new Geo.Batch(geo, mat, boxes.length);
  const m = new Geo.Pose(),
    q = new Geo.Rotation(),
    c = new Geo.Pigment();
  boxes.forEach((b, i) => {
    q.setFromAxisAngle(new Geo.Point(0, 1, 0), angle);
    m.compose(toModel(b.x, b.y, b.z), q, new Geo.Point(b.w, b.h, b.d));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.setRGB(b.shade, b.shade * 0.97, b.shade * 0.92));
  });
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  console.info('[world] filler buildings', boxes.length, 'grid angle', ((angle * 180) / Math.PI).toFixed(1));
  return mesh;
}
export function fillerTrees(city, ground) {
  const [W, H] = city.size;
  const coast = coastLines(city, ground);
  const rnd = seededRandom(77),
    out = [];
  for (let i = 0; i < 2600; i++) {
    const x = (rnd() - 0.5) * 1400,
      y = (rnd() - 0.5) * 1800;
    if (Math.abs(x) < W / 2 + 6 && Math.abs(y) < H / 2 + 6) continue;
    if (isSeaOutside(city, coast, x, y - 15)) continue;
    const h = 6 + rnd() * 8;
    out.push([x, y, Math.max(ground.heightAt(x, y), 1.5) - 0.6, h, 2.5 + rnd() * 2.5, 'default']);
  }
  return out;
}
