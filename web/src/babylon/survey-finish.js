import { channel } from './surface-data.js';
import { PLASTER, BRICK, TIMBER, METAL, STONE, SHUTTER, SLIP_TILE, CORRUGATED } from '../exterior.js';

const surfaces = new Map([
  [PLASTER, 'plaster'],
  [BRICK, 'brick'],
  [TIMBER, 'boards'],
  [METAL, 'metal'],
  [STONE, 'fieldstone'],
  [SHUTTER, 'roller'],
  [SLIP_TILE, 'slips'],
  [CORRUGATED, 'ribs'],
]);

// Reconstruct the original per-instance UVs before batching. Global X/Z
// projection compresses courses on diagonals and breaks sloping lintels.
export function panelUV(g, m, i, sourceUV) {
  const { position, normal, uv, finishData } = g.attributes;
  const e = m.elements;
  const chord = Math.abs(e[4]) + Math.abs(e[6]) < 0.00001;
  const w = Math.hypot(e[0], chord ? 0 : e[1], e[2]);
  const h = Math.hypot(e[4], e[5], e[6]),
    d = Math.hypot(e[8], e[9], e[10]);
  const kind = surfaces.get(finishData.getX(i));
  for (let k = 0; k < position.count; k++) {
    const top = Math.abs(normal.getY(k)) > 0.5;
    const width = Math.abs(normal.getX(k)) > 0.5 ? d : w;
    const height = top ? d : h;
    const s = sourceUV.getX(k) * width + finishData.getY(i);
    const t = sourceUV.getY(k) * height + finishData.getZ(i) + (chord && !top ? e[1] * position.getX(k) : 0);
    if (kind === 'boards' && height > width) uv.setXY(k, t * 0.5, s * 0.5);
    else uv.setXY(k, s * 0.5, t * 0.5);
  }
  return kind;
}

const grain = (x, y) => {
  const s = Math.sin(x * 17.1 + y * 73.77) * 8237.1;
  return s - Math.floor(s);
};
const seam = (x) => Math.abs(x - Math.round(x));
function stone(u, v) {
  // Periodic Voronoi mortar on the same eight by eleven fieldstone grid.
  let a = 9,
    b = 9,
    tint = 1;
  const x = u * 8,
    y = v * 11;
  for (let j = Math.floor(y) - 1; j <= Math.floor(y) + 1; j++) {
    for (let i = Math.floor(x) - 1; i <= Math.floor(x) + 1; i++) {
      const s = (i + 8) % 8,
        t = (j + 11) % 11;
      const distance = (x - i - grain(s, t)) ** 2 + (y - j - grain(t, s + 10)) ** 2;
      if (distance < a) {
        b = a;
        a = distance;
        tint = 0.74 + 0.26 * grain(s + 12, t);
      } else b = Math.min(b, distance);
    }
  }
  return b - a < 0.055 ? 0.48 : tint;
}
const profiles = {
  fieldstone: stone,
  roller: (u, v) => {
    // A folded upper lip catches direct sun above a recessed slat seam.
    const phase = 30 * v - Math.floor(30 * v);
    const patina = 0.965 + 0.035 * grain(Math.floor(30 * v), 2);
    return patina * (phase < 0.105 ? 0.42 : phase < 0.26 ? 0.99 : 0.94 - 0.22 * (phase - 0.26));
  },
  // Eight repeats per tile. The crown covers 26% of the pitch and
  // the two bends lead back to the recessed, darker painted surface.
  'folded-sheet': (u) => {
    const phase = seam(8 * u);
    const t = Math.min(1, Math.max(0, (phase - 0.13) / 0.125));
    return 0.99 - 0.62 * t * t * (3 - 2 * t);
  },
  ribs: (u) => 0.82 + 0.18 * Math.cos(24 * Math.PI * u),
  slips: (u, v) =>
    seam(16 * u) < 0.048 || seam(6 * v) < 0.019
      ? 0.47
      : 0.74 + 0.26 * grain(Math.floor(u * 16), Math.floor(v * 6)),
  boards: (u, v) =>
    seam(v * 12) < 0.024
      ? 0.48
      : 0.78 +
        0.09 * Math.sin(2 * Math.PI * (v * 144 + 0.4 * Math.sin(u * 12.566))) +
        0.12 * grain(3, Math.floor(v * 12)),
};

// One small mipmapped pair per finish, shared across blocks. The original
// per-instance tint remains in the vertex stream.
export function relief(kind, size = 256) {
  const profile = profiles[kind];
  if (!profile) return null;
  const height = new Float32Array(size * size);
  const color = new Uint8Array(size * size * 4),
    normal = new Uint8Array(color.length),
    orm = new Uint8Array(color.length);
  for (let i = 0; i < height.length; i++) {
    const x = i % size,
      y = Math.floor(i / size);
    height[i] = profile((x + 0.5) / size, (y + 0.5) / size);
    const value = Math.round(255 * Math.sqrt(height[i]));
    color.set([value, value, value, 255], i * 4);
  }
  const sample = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let i = 0; i < height.length; i++) {
    const x = i % size,
      y = Math.floor(i / size);
    const a = sample(x - 1, y) - sample(x + 1, y),
      b = sample(x, y - 1) - sample(x, y + 1);
    // Pits accumulate grime. The ridges of folded sheet metal stay smoother
    // than the recessed paint, and bare joint lines stay nonmetallic.
    const folded = kind === 'folded-sheet';
    const metal = folded || kind === 'roller' || kind === 'ribs';
    const pit = Math.max(0, Math.min(1, (0.92 - height[i]) * 2));
    const tooth = Math.min(1, Math.hypot(a, b) * 2);
    const rough = folded
      ? 0.64 + 0.14 * pit
      : metal
        ? 0.43 + 0.22 * pit + 0.08 * tooth
        : 0.73 + 0.15 * pit + 0.09 * tooth;
    orm.set(
      [251 - 65 * pit - 29 * tooth, Math.round(255 * rough), metal ? Math.round(102 * (1 - pit)) : 0, 255],
      4 * i
    );
    const scale = 127 / Math.hypot(a, b, 1);
    normal.set([128 + scale * a, 128 + scale * b, 128 + scale, 255], i * 4);
  }
  const image = (data) => ({ data, width: size, height: size });
  return { albedo: image(color), normal: image(normal), orm: image(orm) };
}

// Use the actual slab overlap recorded by the survey, in facade metres.
// Bake soft occlusion into the existing corner colors, without extra draws.
export function shelterTint(g, m, i, district = false) {
  const { position, normal, finishData, shelter } = g.attributes;
  const reach = shelter?.getW(i);
  if (!reach) return g;
  const e = m.elements,
    w = Math.hypot(e[0], e[2]),
    h = e[5];
  const tint = new Float32Array(position.count * 3).fill(1);
  for (let k = 0; k < position.count; k++) {
    if (Math.abs(normal.getZ(k)) < 0.9) continue;
    const u = position.getX(k),
      v = position.getY(k);
    const horizontal = finishData.getY(i) + w * (u + 0.5);
    const below = shelter.getZ(i) - (finishData.getZ(i) + h * (v + 0.5) + e[1] * u);
    if (below < -0.06) continue;
    const outside = Math.abs(horizontal - shelter.getX(i)) - shelter.getY(i);
    const edge = 0.055 + 0.22 * Math.max(0, below);
    const shade =
      Math.min(1, Math.max(0, 0.5 - outside / (2 * edge))) *
      Math.max(0, 1 - Math.max(0, below) / (1.36 * reach + 0.16));
    // Integrate the overhang's angular extent into the panel vertex colors.
    const penumbra = district ? shade * (1 + (0.73 * Math.atan2(reach, Math.max(0, below))) / 1.571) : shade;
    tint.set([1 - 0.39 * penumbra, 1 - 0.36 * penumbra, 1 - 0.3 * penumbra], 3 * k);
  }
  return { index: g.index, attributes: { ...g.attributes, color: channel(tint, 3) } };
}
