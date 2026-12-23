// Reuse the WebGL perimeter at publication time. These visual stand-ins
// never enter the municipal inventory, traffic graph or collision raster.
import { buildFillerCity, buildSurroundings, fillerTrees } from '../../src/surroundings.js';
import { Ground } from '../../src/data.js';

export function bakeBackdrop(city) {
  const ground = new Ground(city);
  const { geometry: land } = buildSurroundings(city, ground);
  const blocks = buildFillerCity(city, ground);
  const trees = fillerTrees(city, ground);
  const floats = [];
  const [w, h] = city.size;
  // Only keep the visible belt. The source ring is much wider than the
  // WebGPU camera range. Drop the sunken centre, retaining the edge skirt.
  const p = land.attributes.position,
    c = land.attributes.color;
  const keep = (i) => Math.max(Math.abs(p.getX(i)) - w / 2, Math.abs(p.getZ(i)) - h / 2);
  const ids = land.index.array;
  for (let i = 0; i < ids.length; i += 3) {
    const d = Array.from(ids.subarray(i, i + 3), keep);
    if (Math.max(...d) < -2 || Math.min(...d) > 770) continue;
    for (let j = i; j < i + 3; j++) {
      const k = ids[j];
      floats.push(p.getX(k) + 116, p.getY(k) - 15, p.getZ(k) + 188, c.getX(k), c.getY(k), c.getZ(k), 1);
    }
  }
  const vertices = floats.length / 7;
  for (let i = 0; i < blocks.count; i++) {
    const m = blocks.instanceMatrix.array.subarray(i * 16, i * 16 + 16);
    // Bake the translated unit box as a centred Babylon prototype.
    floats.push(
      ...m.subarray(0, 12),
      m[12] + 116,
      m[13] - 15 + m[5] * 0.5,
      m[14] + 188,
      1,
      ...blocks.instanceColor.array.subarray(i * 3, i * 3 + 3),
      1
    );
  }
  for (const [x, y, z, height, r] of trees) floats.push(x + 116, z - 15, -y + 188, height, r);
  return Float32Array.from([vertices, blocks.count, trees.length, ...floats]);
}
