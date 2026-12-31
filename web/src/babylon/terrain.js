import { clip } from '../rivera-lab/walk-kit.js';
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

// Remove the hidden DTM under the solid stair boxes. Preserve the original
// grade, normals and coast weights right up to the cut under each side wall.
// The fragments rejoin their original material and tile in the district batcher.
function trimFlight(stairs, surface, coast, cell) {
  const { position: p, normal: n } = surface.attributes;
  const [cx, cy] = stairs.center;
  const reach = stairs.radius + Math.SQRT2 * cell;
  const parts = [[], []];
  function vertex(k) {
    return [
      p.getX(k),
      p.getY(k),
      p.getZ(k),
      n.getX(k),
      n.getY(k),
      n.getZ(k),
      coast.getX(k),
      coast.getY(k),
      coast.getZ(k),
    ];
  }
  return {
    cut(a, b, c, kind) {
      if (Math.abs(p.getX(a) - cx) > reach || Math.abs(p.getZ(a) + cy) > reach) return false;
      let inside = [vertex(a), vertex(b), vertex(c)];
      const outside = [];
      for (const edge of stairs.edges) {
        const polygon = clip(inside, edge, -1);
        inside = clip(inside, edge);
        if (inside.length < 3) return false;
        for (let i = 2; i < polygon.length; i++) outside.push(polygon[0], polygon[i - 1], polygon[i]);
      }
      parts[kind].push(...outside);
      return true;
    },
    fragments(kind) {
      const points = parts[kind];
      if (!points.length) return;
      const values = (i) => points.flatMap((v) => v.slice(i, i + 3));
      return triangles(values(0), null, kind ? values(6) : null, null, values(3));
    },
  };
}

// Reuse the 2 m DTM and the promenade / dune transitions traced for Buceo.
// Keep the transparent gaps between the street and walkway backed by ground.
export function coastalTerrain(plane, ground, add, edges) {
  const { height, flags, nx, ny, cell, w, h } = ground;
  const { position } = plane.attributes;
  softenBeach(position.array, ground);
  const surface = triangles(position.array, plane.index.array);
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
    // Only the actual beach belongs in the sand pass. Inland park
    // edges are resolved per pixel by the shared land-cover field.
    const lawn = paved || ground.roofTop[k] ? null : duneCover(x, y, false);
    cover[k] = +(z < 1.5 || lawn !== null);
    coast.setXYZ(k, lawn ?? 0, 0.58 + 0.53 * smooth((z - 0.02) / 0.98), 1);
  }
  const source = plane.index.array;
  const groups = [[], []];
  const stairs = ground.beachStairs;
  const flight = stairs && trimFlight(stairs, surface, coast, cell);
  // Only visit grid rows touching the flight, including a cell on each side.
  const row = stairs ? (h / 2 - stairs.center[1]) / cell - 0.5 : 0;
  const margin = stairs ? stairs.radius / cell + 1 : 0;
  const first = Math.floor(row - margin) * nx,
    last = Math.ceil(row + margin + 1) * nx;
  for (let i = 0; i < source.length; i += 3) {
    const a = source[i],
      b = source[i + 1],
      c = source[i + 2];
    if (height[a] < -1 && height[b] < -1 && height[c] < -1) continue;
    const kind = cover[a] === cover[b] || cover[a] === cover[c] ? cover[a] : cover[b];
    if (a >= first && a < last && flight?.cut(a, b, c, kind)) continue;
    groups[kind].push(a, b, c);
  }
  for (const kind of [0, 1]) {
    if (!groups[kind].length) continue;
    if (kind) surface.attributes.color = coast;
    const emit = (g) =>
      add(
        kind ? 'sand' : 'ground',
        g,
        undefined,
        undefined,
        kind ? './textures/coast_sand_01_diff_1k.jpg' : null,
        0,
        kind ? 3.4 : 1.85
      );
    emit({ ...surface, index: channel(Uint32Array.from(groups[kind]), 1) });
    const fragments = flight?.fragments(kind);
    if (fragments) emit(fragments);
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
        ...(part.name === 'beach-access' ? { beachBarrier: true } : {}),
      });
    }
  }
  return bodies;
}
