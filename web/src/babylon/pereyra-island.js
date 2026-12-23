import { triangles } from './surface-data.js';

// The exported median covers only a short piece of the south splitter.
// Use the full IM orthophoto outline in this render layer. Leave the
// physical surface and the traffic graph with their respective owners.
export function isSplitter(ring) {
  return ring.some(([x, y]) => Math.hypot(x + 217.69, y + 187.42) < 0.15);
}

export function pereyraIsland(ground, add) {
  // Counterclockwise, from the tapered tip towards the seaward edge.
  const outline = [
    [-223.06, -194.16],
    [-212.94, -184.96],
    [-215.65, -183.85],
    [-218.93, -181.63],
    [-220.08, -186.46],
  ];
  const center = [-218, -186.5];
  const turf = [],
    rim = [],
    colors = [],
    faces = [],
    blocks = [];
  function at([x, y], rise) {
    return [x, (ground.roadAt?.(x, y) ?? ground.heightAt(x, y)) + rise, -y];
  }
  turf.push(...at(center, 0.093));
  const edge = [];
  for (let i = 0; i < outline.length; i++) {
    const [x, y] = outline[i],
      [u, v] = outline[(i + 1) % outline.length];
    const n = Math.ceil(Math.hypot(x - u, y - v) / 0.94);
    for (let j = 0; j < n; j++) edge.push([x + ((u - x) * j) / n, y + ((v - y) * j) / n]);
  }
  for (let i = 0; i < edge.length; i++) {
    const next = (i + 1) % edge.length;
    const a = edge[i],
      b = edge[next];
    // Inset toward the common centre so adjacent stones meet.
    const inner = (p) => p.map((x, j) => x + 0.064 * (center[j] - x));
    turf.push(...at(inner(a), 0.094));
    faces.push(0, i + 1, next + 1);
    const k = rim.length / 3;
    const tone = i % 2 === 0 ? 0.12 : 2.4;
    for (const p of [a, b]) {
      rim.push(...at(p, -0.045), ...at(p, 0.113), ...at(inner(p), 0.113), ...at(inner(p), 0.075));
      for (const shade of [0.48, 1, 1, 0.6]) colors.push(tone * shade, tone * shade, tone * shade);
    }
    for (let j = k; j < k + 3; j++) blocks.push(j, j + 4, j + 1, j + 1, j + 4, j + 5);
  }
  add('verge', triangles(turf, faces), undefined, { r: 0.52, g: 0.64, b: 0.36 }, null, 0, 2.4);
  add('curb', triangles(rim, blocks, colors), undefined, undefined, null, 0, 1.8);
}
