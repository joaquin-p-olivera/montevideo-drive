import { channel, triangles } from './surface-data.js';
import { ramblaMask, streetAlignedUV } from '../world.js';

// Split only the render copy. beachAccess appends its path to the IM
// sidewalk before solanoWalk can append other, unrelated pavement.
export function promenade(g, rambla, [start, end]) {
  const pos = g.attributes.position,
    idx = g.index.array;
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of rambla.walk)
    for (const [x, y] of ring) {
      bounds[0] = Math.min(bounds[0], x);
      bounds[1] = Math.min(bounds[1], y);
      bounds[2] = Math.max(bounds[2], x);
      bounds[3] = Math.max(bounds[3], y);
    }
  const city = [],
    path = [],
    near = [],
    points = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i],
      b = idx[i + 1],
      c = idx[i + 2];
    if (a >= start && a < end) {
      path.push(a, b, c);
      continue;
    }
    const x = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
    const y = -(pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    if (x < bounds[0] || x > bounds[2] || y < bounds[1] || y > bounds[3]) {
      city.push(a, b, c);
      continue;
    }
    near.push(a, b, c);
    for (const k of [a, b, c]) points.push(pos.getX(k), pos.getY(k), pos.getZ(k));
  }
  const mask = ramblaMask(points, rambla),
    walk = [];
  for (let i = 0; i < near.length; i += 3) (mask[i] ? walk : city).push(near[i], near[i + 1], near[i + 2]);
  const output = [
    [
      'sidewalk',
      {
        attributes: { position: pos, normal: g.attributes.normal },
        index: channel(Uint32Array.from(city), 1),
      },
    ],
  ];
  for (const [kind, list] of [
    ['promenade', walk],
    ['beach-path', path],
  ]) {
    if (!list.length) continue;
    // Duplicate only the split walk, preserving per-corner normals and paving direction.
    const expand = (a) => {
      const out = new Float32Array(list.length * 3);
      list.forEach((i, j) => {
        out[3 * j] = a.getX(i);
        out[3 * j + 1] = a.getY(i);
        out[3 * j + 2] = a.getZ(i);
      });
      return out;
    };
    const xyz = expand(pos);
    const uv = streetAlignedUV(xyz, { near: () => 0 }, 2.4, new Uint8Array(list.length).fill(1), rambla.edge);
    output.push([kind, triangles(xyz, null, null, uv, expand(g.attributes.normal))]);
  }
  return output;
}
