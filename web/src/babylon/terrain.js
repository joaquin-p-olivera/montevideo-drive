import { lawnAt } from './yards.js';
import * as T from 'three';
import { duneCover, promenadeEdge } from '../coastal-cover.js';
import { shoreField, softenBeach } from '../shore.js';

// Reuse the 2 m DTM and the promenade / dune transitions traced for Buceo.
// Keep the transparent gaps between the street and walkway backed by ground.
export function coastalTerrain(plane, ground, add, edges, yards) {
  const { height, flags, nx, ny, cell, w, h } = ground;
  const { position } = plane.attributes;
  softenBeach(position.array, ground);
  plane.computeVertexNormals();
  const colors = new T.BufferAttribute(new Float32Array(position.count * 3), 3);
  plane.setAttribute('color', colors);
  const cover = new Uint8Array(position.count);
  const coast = new T.BufferAttribute(new Float32Array(position.count * 3), 3);
  const edge = Array.from({ length: nx }, (_, i) => promenadeEdge(edges, position.getX(i)));
  for (let k = 0; k < position.count; k++) {
    const x = position.getX(k),
      y = -position.getZ(k),
      z = position.getY(k);
    const limit = edge[k % nx];
    // Keep the coast underneath the parapet, including the half-cell
    // overlap shared with the WebGL renderer. Never change collision flags.
    const paved = flags[k] & 13 && (limit == null || y > limit + cell * 0.5);
    const lawn = paved || ground.roofTop[k] ? null : duneCover(x, y);
    cover[k] = +(z < 1.5 || lawn !== null);
    coast.setXYZ(k, lawn ?? 0, 0.58 + 0.53 * T.MathUtils.smoothstep(z, 0.02, 1), 1);
    colors.setXYZ(k, 1, 1, yards && lawnAt(x, y, flags[k], ground.roofTop[k], yards, k) ? 0 : 1);
  }
  const source = plane.index.array;
  const groups = [[], []];
  for (let i = 0; i < source.length; i += 3) {
    const a = source[i],
      b = source[i + 1],
      c = source[i + 2];
    if (height[a] < -1 && height[b] < -1 && height[c] < -1) continue;
    const kind = cover[a] === cover[b] || cover[a] === cover[c] ? cover[a] : cover[b];
    groups[kind].push(a, b, c);
  }
  add('ground', plane.setIndex(groups[0]), undefined, undefined, null, 0, 1.85);
  if (groups[1].length) {
    plane.setAttribute('color', coast);
    add(
      'sand',
      plane.setIndex(groups[1]),
      undefined,
      undefined,
      './textures/coast_sand_01_diff_1k.jpg',
      0,
      3.4
    );
  }

  // Follow the measured coastline. Extend open water beyond the municipal
  // bounds so the camera sees water right up to the fog / sky horizon.
  const shore = shoreField(ground);
  const depth = shore.map.image.data;
  const length = shore.north + h / 2 + 380;
  const sea = new T.PlaneGeometry(w + 760, length, Math.ceil((w + 760) / 4), Math.ceil(length / 3))
    .rotateX(-Math.PI / 2)
    .translate(0, -0.05, length / 2 - shore.north);
  const p = sea.attributes.position;
  const tint = new T.BufferAttribute(new Float32Array(p.count * 3), 3);
  for (let k = 0; k < p.count; k++) {
    const x = Math.floor((p.getX(k) + w / 2) / cell),
      y = Math.floor((p.getZ(k) + h / 2) / cell);
    const shallows = x >= 0 && x < nx && y >= 0 && y < ny ? 1 - depth[y * nx + x] / 255 : 0;
    tint.setXYZ(k, 1 + 0.79 * shallows, 1 + 0.36 * shallows, 1 + 0.1 * shallows);
  }
  sea.setAttribute('color', tint);
  add('sea', sea, undefined, undefined, null, 0, 14);
}

// These low structures are absent from the municipal building raster.
// Reuse the oriented unit-box instances supplied by the main game. Ignore
// the roof over the porch and the decorative caps. One stair tread blocks
// the descent without closing the whole sidewalk in front of the steps.
export function coastBodies(parts) {
  const bodies = [];
  const matrix = new T.Matrix4();
  for (const part of parts) {
    if (!['rambla-wall', 'parador', 'beach-access'].includes(part.name)) continue;
    const count = part.name === 'beach-access' ? Math.min(part.count, 1) : part.count;
    for (let i = 0; i < count; i++) {
      part.getMatrixAt(i, matrix);
      const m = matrix.elements;
      const half = Math.hypot(m[0], m[2]) / 2,
        width = Math.hypot(m[8], m[10]) / 2;
      bodies.push({
        x: m[12],
        y: -m[14],
        heading: Math.atan2(-m[2], m[0]),
        half,
        width,
        radius: Math.hypot(half, width),
        driver: null,
      });
    }
  }
  return bodies;
}
