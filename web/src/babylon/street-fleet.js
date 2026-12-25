// Use compact close-up shells. Axles, plate identities, wheel
// matrices and collision bounds always belong to the street model.
import { playerModel } from './vehicle-streams.js';
import { assetBytes } from './asset-streams.js';
import { triangles } from './surface-data.js';

export async function streetBodies(models, read = assetBytes) {
  // Wait for both requests before instancing anything. A failed download
  // must never mutate vehicle geometry after batches have been allocated.
  const results = await Promise.allSettled(
    ['suv', 'hatch'].map(async (type) => {
      const model = models[type];
      if (!model) return false;
      if (!model.detail) {
        const buffer = await read('./models/buceo/' + type + '-near.glb.gz', true);
        model.detail = playerModel(buffer, type, true);
      }
      model.districtLod = true;
      return true;
    })
  );
  return results.every((result) => result.status === 'fulfilled' && result.value);
}

// The box truck export is a solid white panel from behind. Model the
// split, rear frame, hinges, latches and reflectors in the trim batch.
export function cargoHardware() {
  const p = [],
    c = [],
    indices = [];
  function rect(x, y, z, w, h, col) {
    const first = p.length / 3;
    p.push(x, y, z, x, y + h, z, x, y + h, z + w, x, y, z + w);
    indices.push(first, first + 2, first + 1, first, first + 3, first + 2);
    for (let j = 0; j < 4; j++) c.push(...col);
  }
  const seal = [0.018, 0.022, 0.027],
    zinc = [0.34, 0.37, 0.39],
    red = [0.63, 0.018, 0.007];
  rect(-2.131, 0.74, -0.78, 1.56, 0.04, seal);
  rect(-2.131, 1.75, -0.78, 1.56, 0.038, seal);
  rect(-2.132, 0.76, -0.018, 0.036, 1.01, seal);
  for (const side of [-1, 1]) {
    rect(-2.131, 0.75, side * 0.76 - 0.019, 0.038, 1.03, seal);
    rect(-2.134, 0.8, side * 0.145 - 0.017, 0.034, 0.94, zinc);
    rect(-2.135, 1.05, side * 0.24 - 0.105, 0.21, 0.052, seal);
    for (const y of [0.87, 1.31, 1.63]) rect(-2.136, y, side * 0.712 - 0.074, 0.148, 0.051, zinc);
    rect(-2.137, 1.68, side * 0.54 - 0.14, 0.28, 0.047, red);
  }
  return triangles(p, indices, c);
}

// A shared centre per pad avoids collapsed triangles. Small tyre contacts
// only need eight perimeter samples, including the four rounded corners.
export function streetContact([a, b], volume = false) {
  const positions = [],
    normals = [],
    colors = [],
    indices = [];
  function vertex(x, z, alpha) {
    positions.push(x, 0.034, z);
    normals.push(0, 1, 0);
    colors.push(0.01, 0.01, 0.01, alpha);
  }
  const round = (x) => Math.sign(x) * Math.sqrt(Math.abs(x));
  function pad(x, z, length, width, opacity, steps) {
    const center = positions.length / 3;
    vertex(x, z, 0.84 * opacity);
    for (const scale of [0.74, 1]) {
      for (let i = 0; i < steps; i++) {
        const angle = (2 * Math.PI * i) / steps;
        const k = positions.length / 3;
        const next = i === steps - 1 ? k - i : k + 1;
        vertex(
          x + length * scale * round(Math.cos(angle)),
          z + width * scale * round(Math.sin(angle)),
          scale < 1 ? 0.68 * opacity : 0
        );
        if (scale < 1) indices.push(center, next, k);
        else indices.push(k - steps, next, k, k - steps, next - steps, next);
      }
    }
  }
  // Match the soft penumbra to the wheelbase. The tyre pads remain
  // anchored to the simulation axles, including the shorter hatchback.
  if (volume) pad(0, 0, a + 0.96, b + 0.34, 0.86, 24);
  else pad(0, 0, 2.43, 1.07, 1, 24);
  for (const x of [-a, a]) for (const z of [-b, b]) pad(x, z, 0.35, 0.255, volume ? 0.95 : 0.76, 8);
  return { positions, normals, colors, indices };
}

// Cut fine demister strips on the actual rear pane. The vertical profile
// varies substantially across the three near shells. Keep these in trim
// so parked and moving cars share one draw and the original transforms.
export function demister({ attributes: { position: p }, index }) {
  const rear = [];
  let low = Infinity,
    high = -Infinity;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2);
    if (Math.max(p.getX(a), p.getX(b), p.getX(c)) > -0.62) continue;
    const y = p.getY(a),
      z = p.getZ(a);
    const ny = (p.getY(b) - y) * (p.getZ(c) - z),
      nz = (p.getY(c) - y) * (p.getZ(b) - z);
    const dx = (p.getX(b) - p.getX(a)) * (p.getY(c) - y) - (p.getX(c) - p.getX(a)) * (p.getY(b) - y);
    if (Math.abs(ny - nz) < 0.6 * Math.abs(dx) + 1e-9) continue;
    rear.push([a, b, c]);
    low = Math.min(low, y, p.getY(b), p.getY(c));
    high = Math.max(high, y, p.getY(b), p.getY(c));
  }
  if (high - low < 0.08) return null;
  const positions = [],
    colors = [],
    indices = [];
  for (let row = 1; row <= 6; row++) {
    const y = low + ((high - low) * row) / 7;
    for (const tri of rear) {
      const hit = [];
      for (let i = 0; i < 3; i++) {
        const a = tri[i],
          b = tri[(i + 1) % 3];
        if (p.getY(a) < y === p.getY(b) < y) continue;
        const t = (y - p.getY(a)) / (p.getY(b) - p.getY(a));
        hit.push([p.getX(a) * (1 - t) + p.getX(b) * t - 0.004, p.getZ(a) * (1 - t) + p.getZ(b) * t]);
      }
      if (hit.length !== 2 || Math.abs(hit[0][1] - hit[1][1]) < 0.0001) continue;
      const first = positions.length / 3;
      for (const [x, z] of hit) {
        positions.push(x, y - 0.0013, z, x, y + 0.0013, z);
        colors.push(0.093, 0.051, 0.033, 0.093, 0.051, 0.033);
      }
      indices.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
    }
  }
  return indices.length ? triangles(positions, indices, colors) : null;
}

// Build only the silhouettes visible through the near shells. Anchor
// the seat shoulders and instrument panel to each exported belt line.
export function cabin(type) {
  const belt = type === 'suv' ? 1.06 : type === 'hatch' ? 0.9 : 0.92;
  const p = [],
    c = [],
    index = [];
  function cushion(x, y, z, depth, height, width, tilt, tint) {
    const start = p.length / 3;
    for (const side of [-1, 1])
      for (const up of [0, 1])
        for (const dir of [-1, 1]) {
          p.push(x + dir * depth * 0.5 - up * tilt, y + up * height, z + side * width * (up ? 0.44 : 0.5));
          const shade = tint * (up ? 1 : 0.42);
          c.push(shade, shade * 0.94, shade * 0.87);
        }
    for (const i of [
      0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5, 2, 6, 3, 3, 6, 7, 0, 1, 4, 1, 5,
      4,
    ])
      index.push(start + i);
  }
  for (const side of [-1, 1]) {
    const z = side * 0.367;
    cushion(0.04, belt - 0.36, z, 0.16, 0.47, 0.49, 0.113, 0.087);
    cushion(-0.082, belt + 0.112, z, 0.14, 0.18, 0.25, 0.028, 0.115);
    cushion(-0.83, belt - 0.22, z, 0.17, 0.31, 0.5, 0.07, 0.061);
    cushion(-0.91, belt + 0.087, z, 0.13, 0.14, 0.23, 0.03, 0.097);
  }
  cushion(0.74, belt - 0.2, 0, 0.44, 0.215, 1.34, 0, 0.045);
  cushion(-0.12, belt - 0.48, 0, 2.2, 0.127, 1.33, 0, 0.018);
  return triangles(p, index, c);
}
