// Run in the regional laboratory. Reuse its actual camera, loader and
// scheduler so that the route exercises checksum, GLB decode and disposal.
import { LAYERS } from '../src/world/streaming.mjs';
import { worldGrid } from '../src/world/grid.mjs';

const span = worldGrid.tileSizeMeters;
export function corridor(catalog, samples, count) {
  const tiles = new Map(catalog.tiles.map((t) => [t.id, t]));
  const centers = samples.filter((s) => s.sample === 'center');
  const n = count ?? centers.length;
  if (!Number.isInteger(n) || n < 2 || n > centers.length) throw Error('Invalid center count');
  const path = centers.slice(0, n).map(({ tile, position }, i) => {
    const t = tiles.get(tile);
    if (!t || position.length !== 2 || !position.every((v, j) => v === t.origin[j] + span / 2))
      throw Error('Position does not match catalog: ' + tile);
    if (i && Math.hypot(...position.map((v, j) => v - centers[i - 1].position[j])) !== span)
      throw Error('Non-adjacent centers: ' + tile);
    return { tile: t, position };
  });
  return path.concat(path.slice(0, -1).reverse());
}

export function samplePose(path, meters, speed) {
  const leg = Math.min(path.length - 2, Math.floor(meters / span));
  const a = path[leg].position,
    b = path[leg + 1].position;
  const direction = b.map((v, j) => Math.sign(v - a[j]));
  return {
    position: a.map((v, j) => v + direction[j] * (meters - leg * span)),
    velocity: direction.map((v) => v * speed),
  };
}

// A layer may be loaded just for neighboring buildings. Require the
// actual building IDs in view and keep gaps in the source data separate.
export function coverage(tile, state) {
  const has = (layer) => state.loaded.includes(tile.id + '/' + layer);
  const groundReady = has('terrain') && has('streets');
  const ids = new Set(state.visibleBuildingIds);
  const ready =
    state.active.includes(tile.id) &&
    LAYERS.every(has) &&
    tile.buildingIds.every((id) => ids.has(id)) &&
    tile.buildingDependencies.every(
      (dep) => state.loaded.includes(dep.tile + '/buildings') && dep.ids.every((id) => ids.has(id))
    );
  return { groundReady, ready };
}

export async function runCorridor(
  lab,
  { samples, count, speed = 32 },
  frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
) {
  if (!(speed > 0 && Number.isFinite(speed))) throw Error('Invalid speed');
  const path = corridor(lab.catalog, samples, count);
  const distance = (path.length - 1) * span;
  const report = {
    revision: lab.revision,
    speedMps: speed,
    distanceMeters: distance,
    route: path.map((p) => p.tile.id),
    missingBuildingReferences: [...new Set(path.map((p) => p.tile))].reduce(
      (sum, t) => sum + t.missingBuildingReferences.length,
      0
    ),
    crossings: [],
    readyCrossings: 0,
    groundReadyCrossings: 0,
    peakReservedBytes: 0,
    peakGeometries: 0,
    peakPending: 0,
    peakTiles: 0,
    peakTriangles: 0,
    peakDrawCalls: 0,
    skippedFrames: 0,
    incompleteMs: 0,
    longestGapMs: 0,
    groundGapMs: 0,
  };
  function observe() {
    const s = lab.snapshot();
    if (s.missing || Object.keys(s.errors).length)
      throw Error('Sector unavailable: ' + s.owner + ' ' + JSON.stringify(s.errors));
    report.peakReservedBytes = Math.max(report.peakReservedBytes, s.residentAndReservedBytes);
    report.peakGeometries = Math.max(report.peakGeometries, s.geometries);
    report.peakTriangles = Math.max(report.peakTriangles, s.triangles);
    report.peakDrawCalls = Math.max(report.peakDrawCalls, s.drawCalls);
    report.peakTiles = Math.max(report.peakTiles, s.active.length);
    report.peakPending = Math.max(report.peakPending, s.pending.length);
    return s;
  }
  try {
    const prep = await frame();
    // The stock DE lab automatically visits catalog.tiles[0] before exposing
    // its testing API. Report that visit separately, especially with a partial package.
    const bootstrap = lab.snapshot();
    report.bootstrap = { owner: bootstrap.owner, errors: bootstrap.errors, pending: bootstrap.pending };
    lab.move(...path[0].position);
    let start;
    // Only the first center waits for its layers. Never pause at a boundary.
    while (true) {
      start = await frame();
      const s = observe();
      if (s.owner === path[0].tile.id && coverage(path[0].tile, s).ready && s.geometries) break;
      if (start - prep > 60000) throw Error('Startup timeout');
    }
    report.startupMs = start - prep;
    const intervals = [];
    let previous = start,
      ownerIndex = 0,
      gap = 0,
      last = { ready: true, groundReady: true };
    while (true) {
      const now = await frame(),
        dt = now - previous;
      previous = now;
      if ((dt * speed) / 1000 >= span / 2) throw Error('Frame gap too long to observe crossings');
      intervals.push(dt);
      if (!last.groundReady) report.groundGapMs += dt;
      gap = last.ready ? 0 : gap + dt;
      if (!last.ready) report.incompleteMs += dt;
      report.longestGapMs = Math.max(report.longestGapMs, gap);
      const meters = Math.min(distance, ((now - start) * speed) / 1000);
      const pose = samplePose(path, meters, speed);
      lab.move(...pose.position, pose.velocity);
      const s = observe();
      if (s.skipped.length) report.skippedFrames++;
      const crossed = s.owner !== path[ownerIndex].tile.id;
      if (crossed) ownerIndex++;
      const tile = path[ownerIndex]?.tile;
      if (tile?.id !== s.owner) throw Error('Unexpected crossing: ' + s.owner);
      last = coverage(tile, s);
      if (crossed) {
        report.crossings.push({ tile: s.owner, elapsedMs: now - start, ...last });
        if (last.ready) report.readyCrossings++;
        if (last.groundReady) report.groundReadyCrossings++;
      }
      if (meters === distance) {
        if (ownerIndex !== path.length - 1) throw Error('Incomplete route');
        report.elapsedMs = now - start;
        report.layersCompleted = s.completed;
        report.cancelled = s.cancelled;
        break;
      }
    }
    intervals.sort((a, b) => a - b);
    report.frames = intervals.length;
    report.p95IntervalMs = intervals[Math.ceil(0.95 * intervals.length) - 1];
    report.maxIntervalMs = intervals.at(-1);
  } finally {
    lab.close();
  }
  // A cancelled parse may finish after close and has to release its resources.
  const cleanup = await frame();
  for (;;) {
    const now = await frame(),
      s = lab.snapshot();
    if (
      !s.pending.length &&
      !s.loaded.length &&
      !s.residentAndReservedBytes &&
      !s.geometries &&
      !Object.keys(s.layerTransforms).length
    ) {
      report.afterClose = {
        reservedBytes: s.residentAndReservedBytes,
        geometries: s.geometries,
        disposed: s.disposed,
        pending: s.pending.length,
      };
      return report;
    }
    if (now - cleanup > 10000) throw Error('Regional resources still active after close');
  }
}
