import { BufferAttribute, BufferGeometry } from 'three';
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
      new BufferGeometry()
        .setAttribute('position', pos)
        .setAttribute('normal', g.attributes.normal)
        .setIndex(city),
    ],
  ];
  for (const [kind, list] of [
    ['promenade', walk],
    ['beach-path', path],
  ]) {
    if (!list.length) continue;
    const group = new BufferGeometry();
    for (const key of ['position', 'normal']) group.setAttribute(key, g.attributes[key]);
    // Each triangle needs its own local frame at changes in curb direction.
    const mesh = group.setIndex(list).toNonIndexed();
    const uv = streetAlignedUV(
      mesh.attributes.position.array,
      { near: () => 0 },
      2.4,
      new Uint8Array(list.length).fill(1),
      rambla.edge
    );
    mesh.setAttribute('uv', new BufferAttribute(uv, 2));
    output.push([kind, mesh]);
  }
  return output;
}
