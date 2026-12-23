import { lawnAt } from './yards.js';
import { channel, triangles } from './surface-data.js';
import { duneCover, promenadeEdge } from '../coastal-cover.js';
import { shorePixels, softenBeach } from '../coast-field.js';

export function smooth(value) {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

// Row zero is north. Use the same diagonal as the municipal terrain so
// that normals, shore classification and heights agree across tile joins.
export function groundGrid(width, length, nx, ny, height, offset = 0) {
  const p = new Float32Array(nx * ny * 3);
  const order = new (nx * ny > 65535 ? Uint32Array : Uint16Array)((nx - 1) * (ny - 1) * 6);
  let j = 0;
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) {
      const k = y * nx + x;
      p[3 * k] = x * (width / (nx - 1)) - width / 2;
      p[3 * k + 1] = height(k);
      p[3 * k + 2] = y * (length / (ny - 1)) - length / 2 + offset;
      if (x + 1 < nx && y + 1 < ny) {
        order[j++] = k;
        order[j++] = k + nx;
        order[j++] = k + 1;
        order[j++] = k + nx;
        order[j++] = k + nx + 1;
        order[j++] = k + 1;
      }
    }
  return { attributes: { position: channel(p, 3) }, index: channel(order, 1) };
}

// Reuse the 2 m DTM and the promenade / dune transitions traced for Buceo.
// Keep the transparent gaps between the street and walkway backed by ground.
export function coastalTerrain(plane, ground, add, edges, yards) {
  const { height, flags, nx, ny, cell, w, h } = ground;
  const { position } = plane.attributes;
  softenBeach(position.array, ground);
  const surface = triangles(position.array, plane.index.array);
  const colors = channel(new Float32Array(position.count * 3), 3);
  surface.attributes.color = colors;
  const cover = new Uint8Array(position.count);
  const coast = channel(new Float32Array(position.count * 3), 3);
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
    coast.setXYZ(k, lawn ?? 0, 0.58 + 0.53 * smooth((z - 0.02) / 0.98), 1);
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
  add(
    'ground',
    { ...surface, index: channel(Uint32Array.from(groups[0]), 1) },
    undefined,
    undefined,
    null,
    0,
    1.85
  );
  if (groups[1].length) {
    surface.attributes.color = coast;
    add(
      'sand',
      { ...surface, index: channel(Uint32Array.from(groups[1]), 1) },
      undefined,
      undefined,
      './textures/coast_sand_01_diff_1k.jpg',
      0,
      3.4
    );
  }

  // Follow the measured coastline. Extend open water beyond the municipal
  // bounds so the camera sees water right up to the fog / sky horizon.
  const shore = shorePixels(ground);
  const depth = shore.pixels;
  const length = shore.north + h / 2 + 380;
  const sea = groundGrid(
    w + 760,
    length,
    Math.ceil((w + 760) / 4) + 1,
    Math.ceil(length / 3) + 1,
    () => -0.05,
    length / 2 - shore.north
  );
  const p = sea.attributes.position;
  const tint = channel(new Float32Array(p.count * 3), 3);
  for (let k = 0; k < p.count; k++) {
    const x = Math.floor((p.getX(k) + w / 2) / cell),
      y = Math.floor((p.getZ(k) + h / 2) / cell);
    const shallows = x >= 0 && x < nx && y >= 0 && y < ny ? 1 - depth[y * nx + x] / 255 : 0;
    tint.setXYZ(k, 1 + 0.79 * shallows, 1 + 0.36 * shallows, 1 + 0.1 * shallows);
  }
  const normals = new Float32Array(p.count * 3);
  for (let k = 0; k < p.count; k++) normals[k * 3 + 1] = 1;
  sea.attributes.normal = channel(normals, 3);
  sea.attributes.color = tint;
  add('sea', sea, undefined, undefined, null, 0, 14);
}

// These low structures are absent from the municipal building raster.
// Reuse the oriented unit-box instances supplied by the main game. Ignore
// the roof over the porch and the decorative caps. One stair tread blocks
// the descent without closing the whole sidewalk in front of the steps.
export function coastBodies(parts) {
  const bodies = [];

  for (const part of parts) {
    if (!['rambla-wall', 'parador', 'beach-access'].includes(part.name)) continue;
    const count = part.name === 'beach-access' ? Math.min(part.count, 1) : part.count;
    for (let i = 0; i < count; i++) {
      const m = part.instanceMatrix.array.subarray(16 * i, 16 * i + 16);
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
