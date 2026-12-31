import { assetBytes, assetStreams } from '../babylon/asset-streams.js';
import { channel, triangles } from '../babylon/surface-data.js';
import { sections } from './dry-ground.js';

// Synthetic maintenance examples in the same metre frames as #549.
// The existing curb, ramp, street furniture and pedestrian plane stay in place.
export const walkSites = [
  { section: 0, station: -4.3, offset: 6.54, model: 'broken' },
  { section: 0, station: -14.5, offset: 6.54, model: 'slab' },
  { section: 1, station: 46.303387, offset: 3.975, model: 'patch' },
];
export const walkModels = {
  plain: 'sidewalks/plain-1',
  broken: 'wear/broken-0',
  slab: 'wear/slab-1',
  patch: 'wear/patch-1',
};

// The district prepares the source before the ground material is built.
// Reuse the decoded atlas for both passes. Other modes don't initiate a load.
let source;
export function walkSource() {
  return source;
}

export async function loadWalkKit() {
  source = null;
  try {
    const map = new Image();
    map.src = './textures/rivera/walk-kit.webp';
    const meshes = Object.keys(walkModels).map(async (name) => {
      const { parts } = assetStreams(await assetBytes('./babylon/walk-kit/' + name + '.glb.gz', true));
      const g = parts[0]?.geometry;
      if (
        parts.length !== 1 ||
        !g?.index ||
        !g.attributes.position ||
        !g.attributes.uv ||
        !g.attributes.color
      )
        throw Error('Invalid walk mesh ' + name);
      return [name, g];
    });
    const [parts] = await Promise.all([Promise.all(meshes), map.decode()]);
    if (map.naturalWidth !== 1024 || map.naturalHeight !== 512) throw Error('Invalid walk atlas');
    source = map;
    return { ...Object.fromEntries(parts), map };
  } catch (error) {
    console.warn('Using original sidewalk', error);
    return null;
  }
}

// Polygon clipping in the horizontal plane. Interpolate the rest of each
// vertex (grade or GLB relief, texture coordinates and occlusion) at the cut.
export function clip(poly, distance, sign = 1) {
  const out = [];
  let a = poly.at(-1);
  if (!a) return out;
  let u = sign * distance(a);
  for (const b of poly) {
    const v = sign * distance(b);
    if (u * v < 0) out.push(a.map((x, i) => x + ((b[i] - x) * u) / (u - v)));
    if (v >= 0) out.push(b);
    a = b;
    u = v;
  }
  return out;
}
const cross = ([x, z], [u, v], [s, t]) => (u - x) * (t - z) - (v - z) * (s - x);
const edges = [([x]) => 1.8 + x, ([x]) => 1.8 - x, ([, z]) => 0.9 + z, ([, z]) => 0.9 - z];

// Split long fracture edges on both top and side faces. The displacement
// depends only on plan coordinates so neighbouring faces share their edge.
function fracture(a, b, c, out, depth = 0) {
  const middle = (v, w) => {
    const m = v.map((x, i) => (x + w[i]) / 2);
    if (
      Math.abs(v[0] - w[0]) > 0.018 &&
      Math.abs(v[1] - w[1]) > 0.018 &&
      Math.abs(m[0]) < 0.59 &&
      Math.abs(m[1]) < 0.29
    ) {
      m[0] += (0.014 / (1 + depth)) * Math.sin(m[1] * 117 + m[0] * 87);
      m[1] += (0.012 / (1 + depth)) * Math.cos(m[1] * 67 - m[0] * 131);
    }
    return m;
  };
  const ab = middle(a, b),
    bc = middle(b, c),
    ca = middle(c, a);
  for (const tri of [
    [a, ab, ca],
    [ab, b, bc],
    [ca, bc, c],
    [ab, bc, ca],
  ]) {
    if (
      depth < 2 &&
      tri.some(
        (v, i) => Math.abs(v[0] - tri[(i + 1) % 3][0]) > 0.022 && Math.abs(v[1] - tri[(i + 1) % 3][1]) > 0.022
      )
    )
      fracture(...tri, out, depth + 1);
    else out.push(tri);
  }
}

function pieces(kit, model) {
  const result = [];
  for (const name of ['plain', model]) {
    const {
      attributes: { position: p, color },
      index,
    } = kit[name];
    const plain = name === 'plain';
    function vertex(i) {
      const x = p.getX(i),
        z = p.getZ(i) - (plain ? 0.9 : 0.6);
      const h = p.getY(i);
      const cavity = name === 'broken' && Math.abs(x) < 0.601 && Math.abs(z) < 0.301;
      // Lift crushed blacks on the bed and vary the broken edges independently.
      const shade = cavity ? 0.36 + 0.64 * color.getX(i) : 1;
      return [x, z, h, shade];
    }
    for (let i = 0; i < index.count; i += 3) {
      const a = vertex(index.getX(i)),
        b = vertex(index.getX(i + 1)),
        c = vertex(index.getX(i + 2));
      const x = Math.abs((a[0] + b[0] + c[0]) / 3),
        z = (a[1] + b[1] + c[1]) / 3;
      // Keep the outer course of plain tiles, never its curb or the 8x4
      // interior replaced by wear. The cut follows complete 30 cm cells.
      if (plain && (z > 0.9 || (x < 1.2 && Math.abs(z) < 0.6))) continue;
      if (
        name === 'broken' &&
        [a, b, c].every((q) => Math.abs(q[0]) < 0.6 && Math.abs(q[1]) < 0.3) &&
        Math.max(a[1], b[1], c[1]) - Math.min(a[1], b[1], c[1]) > 0.07
      )
        fracture(a, b, c, result);
      else result.push([a, b, c]);
    }
  }
  return result;
}

export function walkFrame(site) {
  const {
    origin: [x, y],
    heading,
  } = sections[site.section];
  const ox = x + Math.cos(heading) * site.station + Math.sin(heading) * site.offset,
    oz = -y - Math.sin(heading) * site.station + Math.cos(heading) * site.offset;
  const axis = sections[0].heading - (site.section * Math.PI) / 2;
  const c = Math.cos(axis),
    s = Math.sin(axis);
  return {
    local: (u, v, h) => [c * (u - ox) - s * (v - oz), s * (u - ox) + c * (v - oz), h],
    world: ([u, v, h]) => [ox + c * u + s * v, h, oz - s * u + c * v],
    ox,
    oz,
  };
}

// One phase for all ordinary sidewalks, including the untouched survey,
// clipped remnants and the top surfaces of the fragments. The base map
// contains 18 cells per repeat and the existing material scales UVs by 1/3.
const grid = walkFrame(walkSites[0]);
export function walkUV(x, z) {
  const [u, v] = grid.local(x, z, 0);
  return [u / 1.8, -v / 1.8];
}

// Split the insert on the actual municipal triangles. A single fitted
// plane would leave a step where the crossfall or road grade changes.
export function replaceWalk(part, kit, site) {
  const { local, world, ox, oz } = walkFrame(site);
  const p = part.attributes.position,
    idx = part.index.array;
  const cuts = [],
    removed = new Set(),
    remaining = [],
    positions = [],
    colors = [];
  let area = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i],
      b = idx[i + 1],
      c = idx[i + 2];
    if (
      Math.max(p.getX(a), p.getX(b), p.getX(c)) < ox - 2.1 ||
      Math.min(p.getX(a), p.getX(b), p.getX(c)) > ox + 2.1 ||
      Math.max(p.getZ(a), p.getZ(b), p.getZ(c)) < oz - 2.1 ||
      Math.min(p.getZ(a), p.getZ(b), p.getZ(c)) > oz + 2.1
    )
      continue;
    const face = [a, b, c].map((k) => local(p.getX(k), p.getZ(k), p.getY(k)));
    let inside = face;
    const scraps = [];
    for (const edge of edges) {
      scraps.push(clip(inside, edge, -1));
      inside = clip(inside, edge);
    }
    let covered = 0;
    for (let j = 2; j < inside.length; j++)
      covered += Math.abs(cross(inside[0], inside[j - 1], inside[j])) / 2;
    if (covered < 1e-10) continue;
    area += covered;
    removed.add(i);
    cuts.push(face);
    for (const poly of scraps)
      for (let j = 2; j < poly.length; j++) {
        if (Math.abs(cross(poly[0], poly[j - 1], poly[j])) > 1e-10)
          remaining.push(...world(poly[0]), ...world(poly[j - 1]), ...world(poly[j]));
      }
  }
  // Fail closed on a new layout, missing surface, or overlapping sidewalks.
  if (Math.abs(area - 3.6 * 1.8) > 0.0001) return null;
  const models = pieces(kit, site.model);
  for (const [a, b, c] of cuts) {
    const det = cross(a, b, c);
    const signed = Math.sign(det);
    const elevation = (q) => (a[2] * cross(b, c, q) + b[2] * cross(c, a, q) + c[2] * cross(a, b, q)) / det;
    for (const tri of models) {
      let poly = clip(tri, (q) => cross(a, b, q), signed);
      poly = clip(poly, (q) => cross(b, c, q), signed);
      poly = clip(poly, (q) => cross(c, a, q), signed);
      for (let i = 2; i < poly.length; i++) {
        for (const v of [poly[0], poly[i - 1], poly[i]]) {
          positions.push(...world([v[0], v[1], v[2] + elevation(v)]));
          // The bed is mineral fill. Preserve interpolated AO and mark only
          // its horizontal faces with a warm red/green ratio.
          const bed = site.model === 'broken' && poly.every((q) => q[2] < -0.0489);
          colors.push(v[3] * (bed ? 1.3 : 1), v[3], v[3]);
        }
      }
    }
  }
  if (!positions.length) return null;
  const insert = triangles(positions, null, colors);
  const border = triangles(remaining);
  part.index = channel(
    idx.filter((_, i) => !removed.has(i - (i % 3))),
    1
  );
  return { insert, border, area, removed: removed.size };
}
