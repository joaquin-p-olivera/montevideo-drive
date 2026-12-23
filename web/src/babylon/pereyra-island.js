import { railStart } from './pereyra-paint.js';
import { triangles } from './surface-data.js';

import { outline, center, posts } from './pereyra-footprint.js';

// The exported median covers only a short piece of the south splitter.
export function isSplitter(ring) {
  return ring.some(([x, y]) => Math.hypot(x + 217.69, y + 187.42) < 0.15);
}

export function pereyraIsland(ground, add) {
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

// Shallow, traversable stone ribs. Sample each corner independently on
// the slope instead of extending the level lawn into the approach.
export function approachDetails(ground, add) {
  const pos = [],
    indices = [],
    colors = [];
  function ring(x, y, dx, dy, w, l, rise, tone, onRoad) {
    const first = pos.length / 3;
    for (const [a, b] of [
      [-l, -w],
      [l, -w],
      [l, w],
      [-l, w],
    ]) {
      const u = x + a * dx - b * dy,
        v = y + a * dy + b * dx;
      const h = onRoad ? ground.roadAt(u, v) : ground.heightAt(x, y);
      pos.push(u, h + rise, -v);
      colors.push(tone, tone * 0.96, tone * 0.86);
    }
    return first;
  }
  function band(k) {
    for (let i = 0; i < 4; i++) {
      const a = k + i,
        b = k + ((i + 1) % 4);
      indices.push(a, b, a + 4, b, b + 4, a + 4);
    }
  }
  function cap(k) {
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const [x, y] = railStart;
  const dx = outline[0][0] - x,
    dy = outline[0][1] - y,
    length = Math.hypot(dx, dy);
  const count = Math.round(length / 0.31);
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const layer = (l, w, r, tone) =>
      ring(x + t * dx, y + t * dy, dx / length, dy / length, w, l, r, tone, true);
    band(layer(0.15, 0.215, -0.018, 0.19));
    band(layer(0.14, 0.205, 0.018, 0.75));
    cap(layer(0.088, 0.163, 0.047, 1.04 + (i % 3) * 0.1));
  }
  for (const post of posts) {
    const layer = (w, h, tone) =>
      ring(post.x, post.y, Math.cos(post.heading), Math.sin(post.heading), w, w, h, tone, false);
    band(layer(post.width, -0.14, 0.82));
    band(layer(post.width, 0.56, 2.5));
    cap(layer(0.085, 0.63, 2.7));
  }
  add('curb', triangles(pos, indices, colors), undefined, undefined, null, 0, 1.8);
}
