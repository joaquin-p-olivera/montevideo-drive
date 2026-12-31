// Reuse the WebGL perimeter at publication time. These visual stand-ins
// never enter the municipal inventory, traffic graph or collision raster.
import { buildFillerCity, buildSurroundings, fillerTrees } from '../../src/surroundings.js';
import { Ground } from '../../src/data.js';

// The perimeter tapers towards the sea, while Ground.heightAt clamps to
// the last survey sample. Interpolate on the exact b-c diagonal drawn by
// buildSurroundings, including its submerged overlap with the district.
export function perimeterHeight(p, x, y) {
  const n = Math.sqrt(p.count);
  // Only X is nonuniform. Locate the same cell used by the index
  // buffer, including the shortened interval next to the coast.
  let left = 0,
    right = n - 1;
  while (right - left > 1) {
    const mid = (left + right) >> 1;
    if (p.getX(mid) <= x) left = mid;
    else right = mid;
  }
  const u = left + (x - p.getX(left)) / (p.getX(right) - p.getX(left));
  const v = (-y - p.getZ(0)) / (p.getZ(n) - p.getZ(0));
  if (!(u >= 0 && v >= 0 && u < n - 1 && v < n - 1)) return -Infinity;
  const i = Math.floor(u) + n * Math.floor(v);
  const a = u - Math.floor(u);
  const b = v - Math.floor(v);
  return a + b <= 1
    ? (1 - a - b) * p.getY(i) + a * p.getY(i + 1) + b * p.getY(i + n)
    : (a + b - 1) * p.getY(i + n + 1) + (1 - a) * p.getY(i + n) + (1 - b) * p.getY(i + 1);
}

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
  let count = 0;
  for (const [x, y, , height, r] of trees) {
    // Only procedural stand-ins are filtered. Leave a clear beach between
    // the water and the first trees, including a crown radius on slopes.
    const z = perimeterHeight(p, x, y);
    if (z < 0.45 || perimeterHeight(p, x, y - r - 15) < 0.1) continue;
    floats.push(x + 116, z - 15, -y + 188, height, r);
    count++;
  }
  return Float32Array.from([vertices, blocks.count, count, ...floats]);
}
