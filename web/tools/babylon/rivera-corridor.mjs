// Convert the certified regional meshes to a small, core-specific Play patch.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { assetStreams } from '../../src/babylon/asset-streams.js';
import { roadSampler } from '../../src/wheel-contact.js';
import { strip } from '../../src/world/wall-strip.mjs';
import { matchedElevations } from '../../src/solano.js';
import { planSelection, validateCatalog } from '../../src/world/streaming.mjs';

const reference = new URL('../../../pipeline/reference/rivera/', import.meta.url);
const origin = [580350, 6137950];
const halfWidth = 150;
const sha = (data) => createHash('sha256').update(data).digest('hex');
const unpack = (name) => gunzipSync(readFileSync(new URL(name + '.gz', reference)));

function meshes({ tile, asset }) {
  const bytes = unpack(asset.path);
  if (bytes.length !== asset.bytes || sha(bytes) !== asset.sha256) throw Error('Invalid asset ' + asset.path);
  const { parts } = assetStreams(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  return parts.map(({ name, geometry }) => {
    const p = geometry.attributes.position.array,
      pos = new Float64Array(p.length);
    for (let i = 0; i < p.length; i += 3) {
      pos[i] = p[i] + tile.origin[0] - origin[0];
      pos[i + 1] = -p[i + 2] + tile.origin[1] - origin[1];
      pos[i + 2] = p[i + 1] + tile.origin[2];
    }
    return { name, pos, idx: geometry.index.array };
  });
}

// Use metre-spaced ties and reserve the intervening half metres for validation.
// Endpoints are ties so this never projects outside the measured overlap.
export function calibrate(play, west, east, x, start, end) {
  if (![start, end, x].every(Number.isFinite) || end <= start || !Number.isInteger(2 * (end - start)))
    throw Error('Invalid sample interval');
  const ties = [],
    errors = [],
    gaps = [],
    offsets = [];
  for (let y = start; y <= end; y += 0.5) {
    const a = west(x, y),
      b = east(x, y),
      z = play(x, y);
    if (![a, b, z].every(Number.isFinite)) throw Error('Incomplete Rivera road overlap');
    gaps.push(Math.abs(a - b));
    offsets.push((a + b) / 2 - z);
  }
  for (let i = 0; i < offsets.length; i += 2) ties.push(offsets[i]);
  if (offsets.length % 2 === 0) ties.push(offsets.at(-1));
  const correction = (y) => {
    if (y < start || y > end) return;
    if (y === end) return ties.at(-1);
    const i = Math.floor(y - start),
      f = (y - start - i) / Math.min(1, end - start - i);
    return ties[i] + f * (ties[i + 1] - ties[i]);
  };
  for (let i = 1; i < offsets.length - 1; i += 2)
    errors.push(Math.abs(offsets[i] - correction(start + i / 2)));
  const gap = Math.max(...gaps),
    maxError = Math.max(...errors);
  if (!errors.length || gap > 0.001 || maxError > 0.01) throw Error('Rivera seam outside tolerance');
  const report = {
    x,
    start,
    end,
    ties,
    gap,
    checks: errors.length,
    maxError,
    rmse: Math.sqrt(errors.reduce((s, e) => s + e * e, 0) / errors.length),
    raw: [Math.min(...offsets), Math.max(...offsets)],
  };
  return {
    report,
    height(y) {
      const delta = correction(y);
      if (delta === undefined) return;
      const a = west(x, y),
        b = east(x, y);
      if (Math.abs(a - b) <= 0.001) return (a + b) / 2 - delta;
    },
  };
}

// Split crossing faces in place. Both halves and both materials share the
// same new edge point. Keep the source plane beyond the supported profile.
export function splitRoad(arrays, { report: { x, start, end }, height }) {
  const p = arrays.road_pos,
    points = [],
    cuts = new Map(),
    changes = {};
  let maxMove = 0;
  function intersect(a, b) {
    if (p[3 * a] > p[3 * b]) return intersect(b, a);
    if (p[3 * a] === x || p[3 * b] === x) return;
    const t = (x - p[3 * a]) / (p[3 * b] - p[3 * a]);
    const mix = (k) => p[3 * a + k] + t * (p[3 * b + k] - p[3 * a + k]);
    const y = mix(1),
      z = mix(2),
      target = height(y);
    // Keep the displacement below the 8 mm paint lift. Tyres still use Play.
    if (!Number.isFinite(target) || Math.abs(target - z) > 0.005) return;
    maxMove = Math.max(maxMove, Math.abs(target - z));
    const key = y + '/' + z;
    if (cuts.has(key)) return cuts.get(key);
    const index = (p.length + points.length) / 3;
    cuts.set(key, index);
    points.push(x, y, target);
    return index;
  }
  for (const name of ['road_idx', 'road_concrete_idx']) {
    const idx = arrays[name],
      rows = [];
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i],
        b = idx[i + 1],
        c = idx[i + 2];
      const ys = [p[3 * a + 1], p[3 * b + 1], p[3 * c + 1]];
      if (Math.min(...ys) > end || Math.max(...ys) < start) continue;
      const vs = [a, b, c],
        sides = vs.map((v) => p[3 * v] < x);
      if (sides.every((s) => s === sides[0])) continue;
      const k = sides.findIndex((s, j) => s !== sides[(j + 1) % 3] && s !== sides[(j + 2) % 3]);
      const u = vs[k],
        v = vs[(k + 1) % 3],
        w = vs[(k + 2) % 3];
      const l = intersect(u, v),
        r = intersect(u, w);
      if (l !== undefined && r !== undefined) rows.push([i, u, l, r, l, v, w, l, w, r]);
      else if (l !== undefined) rows.push([i, u, l, w, l, v, w]);
      else if (r !== undefined) rows.push([i, u, v, r, v, w, r]);
    }
    changes[name] = rows;
  }
  if (!cuts.size) throw Error('No calibrated Rivera road vertices');
  return { points, changes, maxMove };
}

// Index only real vertical walls. A roof diagonal or shared party wall
// must never be sufficient evidence for a second set of windows.
function wallIndex(tasks) {
  const bins = new Map();
  for (const task of tasks) {
    if (task.layer !== 'buildings') continue;
    const allowed = new Set(task.ids ?? task.tile.buildingIds);
    for (const { name, pos: p, idx } of meshes(task)) {
      if (!allowed.has(name)) continue;
      for (let i = 0; i < idx.length; i += 3) {
        const vertices = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3];
        for (let j = 0; j < 3; j++) {
          const a = vertices[j],
            b = vertices[(j + 1) % 3],
            c = vertices[(j + 2) % 3];
          if (p[a] !== p[b] || p[a + 1] !== p[b + 1] || Math.abs(p[a + 2] - p[b + 2]) < 2.4) continue;
          const x = p[a],
            y = p[a + 1],
            X = p[c],
            Y = p[c + 1];
          const key = Math.floor((x + X) / 2);
          if (!bins.has(key)) bins.set(key, []);
          bins.get(key).push({ x, y, X, Y, name, owner: task.tile.id });
        }
      }
    }
  }
  return (x, y, X, Y) => {
    const mid = Math.floor((x + X) / 2),
      matches = new Map();
    const close = (a, b, c, d) => Math.hypot(a - x, b - y) <= 0.15 && Math.hypot(c - X, d - Y) <= 0.15;
    for (let i = mid - 1; i <= mid + 1; i++)
      for (const w of bins.get(i) ?? []) {
        if (close(w.x, w.y, w.X, w.Y) || close(w.X, w.Y, w.x, w.y)) matches.set(w.name, w.owner);
      }
    return matches.size === 1 ? [...matches][0] : null;
  };
}

function frontages(city, tasks, [east, north]) {
  const walls = wallIndex(tasks);
  const authored = new Set(matchedElevations(city).rows.map(([id]) => id));
  const { wall_pos: p, wall_front: front, wall_bld: ids } = city.arrays;
  const inside = (x, y) =>
    Math.abs(x + origin[0] - east) <= halfWidth && Math.abs(y + origin[1] - north) <= halfWidth;
  const rows = [];
  for (let i = 0; i < ids.length; i += 3) {
    const id = ids[i];
    if (
      !front[i] ||
      !strip(city.arrays, i) ||
      front[i] !== front[i + 3] ||
      authored.has(id) ||
      city.buildings[id][4] === 3
    )
      continue;
    const j = 3 * i,
      x = p[j],
      y = p[j + 1],
      X = p[j + 3],
      Y = p[j + 4];
    if (!inside(x, y) || !inside(X, Y) || Math.hypot(X - x, Y - y) <= 1.72) continue;
    const match = walls(x, y, X, Y);
    if (match) rows.push([i, id, ...match]);
  }
  // Retain one-to-one building correspondences only, even across tile edges.
  const byLocal = new Map(),
    byRegional = new Map();
  function record(map, key, value) {
    if (!map.has(key)) map.set(key, value);
    else if (map.get(key) !== value) map.set(key, null);
  }
  for (const [, id, name] of rows) {
    record(byLocal, id, name);
    record(byRegional, name, id);
  }
  return rows.filter(([, id, name]) => byLocal.get(id) === name && byRegional.get(name) === id);
}

export function compileCorridor(city, raw, core) {
  const manifest = JSON.parse(readFileSync(new URL('rivera.json', reference)));
  const world = JSON.parse(unpack('world.json'));
  if (
    manifest.worldRevision !== world.revision ||
    manifest.localMesh !== sha(raw) ||
    manifest.unresolvedInsideCrop !== 0
  )
    throw Error('Incompatible Rivera reference');
  const center = manifest.audit.center;
  const tiles = validateCatalog(world);
  const plan = planSelection(tiles, ...center, { radius: halfWidth });
  if (plan.active.length !== 4 || manifest.sectors.some((s) => !plan.active.includes(s.id)))
    throw Error('Incomplete Rivera selection');
  const tasks = [...plan.tasks.values()];
  function sample(id) {
    const { pos, idx } = meshes(plan.tasks.get(id + '/streets')).find((part) => part.name === 'road');
    return roadSampler({ road_pos: pos, road_idx: idx });
  }
  // Southern pair at the surveyed crossing. Do not extrapolate to the north pair.
  const profile = calibrate(
    roadSampler(city.arrays),
    sample('x0_y-8'),
    sample('x1_y-8'),
    580256 - origin[0],
    188.5,
    212
  );
  return {
    version: 1,
    core,
    revision: world.revision,
    grid: world.grid,
    axes: world.axes,
    verticalReference: world.verticalReference,
    origin,
    center,
    halfWidth,
    sectors: plan.active.map((id) => {
      const { origin, bounds, buildingDependencies, missingBuildingReferences } = tiles.get(id);
      return {
        id,
        origin,
        bounds,
        buildingDependencies,
        unresolvedOutsideCrop: missingBuildingReferences.length,
      };
    }),
    calibration: profile.report,
    road: splitRoad(city.arrays, profile),
    fronts: frontages(city, tasks, center),
  };
}

export function publishCorridor(out, city, raw, core) {
  const data = JSON.stringify(compileCorridor(city, raw, core)),
    hash = sha(data);
  writeFileSync(new URL('rivera-' + hash + '.json', out), data);
  return hash;
}
