// Sprints 12–13: drive the real regional scheduler on a virtual clock.
// No assets are fetched. A resolved task represents a GLB becoming attachable.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { tileBounds, tileId, worldGrid } from '../src/world/grid.mjs';
import { LAYERS, StreamManager } from '../src/world/streaming.mjs';

const MiB = 1024 ** 2;
const hz = 30;
const speed = 32; // metres/second
const legTicks = (worldGrid.tileSizeMeters * hz) / speed;

export function fixture() {
  const tiles = [];
  for (let x = 0; x < 20; x++)
    for (let y = 0; y < 15; y++) {
      const id = tileId(x, y);
      const bounds = tileBounds(x, y);
      const neighbor = tileId(x, y + 1);
      const assets = Object.fromEntries(
        LAYERS.map((layer, i) => {
          const sha256 = (tiles.length * LAYERS.length + i).toString(16).padStart(64, '0');
          return [layer, { bytes: MiB, sha256, path: 'assets/' + sha256 + '.glb' }];
        })
      );
      tiles.push({
        id,
        index: [x, y],
        bounds,
        origin: [...bounds.slice(0, 2), 0],
        assets,
        buildingIds: [id + '-shared', id + '-local'],
        missingBuildingReferences: [],
        buildingDependencies: y < 14 ? [{ tile: neighbor, ids: [neighbor + '-shared'] }] : [],
      });
    }
  // Start inside the grid so that overshooting a turn has a valid neighbor.
  tiles.unshift(
    ...tiles.splice(
      tiles.findIndex((t) => t.id === tileId(5, 5)),
      1
    )
  );
  return {
    kind: 'regional-world',
    schemaVersion: 1,
    revision: 'a'.repeat(64),
    grid: worldGrid,
    verticalReference: 'native-municipal-lidar-z; datum unverified',
    axes: 'GLB east, up, -north',
    tiles,
  };
}

// Find a connected right angle, even on an irregular or disjoint catalog.
// A minimal two-sector export can still exercise a straight round trip.
function route(tiles, samples) {
  if (samples) {
    const path = samples
      .filter((s) => s.sample === 'center')
      .map((s) => {
        const t = tiles.get(s.tile);
        assert.ok(t, 'Unknown sector ' + s.tile);
        assert.deepEqual(
          s.position,
          t.origin.slice(0, 2).map((v) => v + worldGrid.tileSizeMeters / 2)
        );
        return t;
      });
    assert.ok(path.length >= 2, 'Need at least two centers');
    for (let i = 1; i < path.length; ++i) {
      const [x, y] = path[i].index;
      const [u, v] = path[i - 1].index;
      assert.equal(Math.abs(x - u) + Math.abs(y - v), 1, 'Non-adjacent sectors');
    }
    return path.concat(path.slice(0, -1).reverse());
  }
  let pair;
  for (const pivot of tiles.values()) {
    const [x, y] = pivot.index;
    const a = tiles.get(tileId(x - 1, y)) ?? tiles.get(tileId(x + 1, y));
    const b = tiles.get(tileId(x, y + 1)) ?? tiles.get(tileId(x, y - 1));
    if (a && b) return [a, pivot, b, pivot, a];
    if (a || b) pair = [pivot, a ?? b, pivot];
  }
  assert.ok(pair, 'No adjacent sectors in world.json');
  return pair;
}

export async function drive(
  catalog,
  { lookAheadSeconds = 3, KiBps = 1024, limits = {}, samples, laps = 1 } = {}
) {
  assert.ok(Number.isInteger(laps) && laps >= 1 && laps <= 30, 'Invalid lap count');
  assert.ok(Number.isFinite(KiBps) && KiBps > 0);
  const queue = new Set();
  const visible = new Map();
  let clock = 0;
  const report = {
    lookAheadSeconds,
    KiBps,
    hz,
    speedMps: speed,
    peakTiles: 0,
    peakPending: 0,
    peakReservedBytes: 0,
    staleAttachments: 0,
    crossings: 0,
    readyCrossings: 0,
    incompleteTicks: 0,
    skippedTicks: 0,
    maxGapTicks: 0,
  };
  const manager = new StreamManager(
    catalog,
    {
      load(task, signal) {
        const latency = hz / 10 + Math.ceil((hz * task.asset.bytes) / (KiBps * 1024));
        return new Promise((resolve) => queue.add({ at: clock + latency, resolve, task, signal }));
      },
      attach(r) {
        if (r.signal.aborted) report.staleAttachments++;
      },
      visibility(r, task) {
        visible.set(r.task.key, task.ids);
      },
      dispose(r) {
        visible.delete(r.task.key);
      },
      change(s) {
        report.peakTiles = Math.max(report.peakTiles, s.active.length);
        report.peakPending = Math.max(report.peakPending, s.pending.length);
        report.peakReservedBytes = Math.max(report.peakReservedBytes, s.residentAndReservedBytes);
      },
    },
    { ...limits, lookAheadSeconds }
  );
  const path = route(manager.tiles, samples);
  report.route = path.map((t) => t.id);
  report.missingBuildingReferences = [...new Set(path)].reduce(
    (n, t) => n + t.missingBuildingReferences.length,
    0
  );
  async function tick() {
    clock++;
    for (const r of queue) {
      if (r.at > clock && !r.signal.aborted) continue;
      queue.delete(r);
      // Simulate a stale decode completing even after its request was aborted.
      r.resolve(r);
    }
    await Promise.resolve();
  }
  const center = (t) => t.origin.slice(0, 2).map((x) => x + worldGrid.tileSizeMeters / 2);
  manager.update(...center(path[0]));
  while (queue.size) await tick(); // initial load excluded from moving samples
  report.startupTicks = clock;
  let owner = path[0].id;
  let gap = 0;
  // Keep in-flight requests, visibility and the same budget at reversals.
  report.laps = [];
  for (let lap = 0; lap < laps; lap++) {
    const { readyCrossings, incompleteTicks } = report;
    const start = clock;
    for (let i = 1; i < path.length; i++) {
      const a = center(path[i - 1]),
        b = center(path[i]);
      const velocity = b.map((end, k) => Math.sign(end - a[k]) * speed);
      for (let j = 0; j < legTicks; j++) {
        const p = a.map((x, k) => x + (velocity[k] * j) / hz);
        manager.update(...p, velocity);
        const { selection } = manager;
        const tile = manager.tiles.get(selection.owner);
        assert.ok(tile, 'Route left the catalog');
        // Include every cross-border building referenced by this sector.
        const ready =
          LAYERS.every((layer) => visible.get(tile.id + '/' + layer) === null) &&
          tile.buildingDependencies.every((dep) => {
            const ids = visible.get(dep.tile + '/buildings');
            return ids === null || dep.ids.every((id) => ids?.includes(id));
          });
        if (tile.id !== owner) {
          report.crossings++;
          if (ready) report.readyCrossings++;
          owner = tile.id;
        }
        if (!ready) report.incompleteTicks++;
        if (selection.skipped.length) report.skippedTicks++;
        gap = ready ? 0 : gap + 1;
        report.maxGapTicks = Math.max(report.maxGapTicks, gap);
        await tick();
      }
    }
    assert.equal(owner, path[0].id);
    report.laps.push({
      seconds: (clock - start) / hz,
      readyCrossings: report.readyCrossings - readyCrossings,
      incompleteTicks: report.incompleteTicks - incompleteTicks,
      reservedAtReturn: manager.snapshot().residentAndReservedBytes,
    });
  }
  manager.update(...center(path.at(-1)));
  assert.equal(report.crossings, laps * (path.length - 1));
  assert.deepEqual(manager.snapshot().errors, {});
  report.cancelledBeforeClose = manager.metrics.cancelled;
  manager.close();
  await tick();
  const end = manager.snapshot();
  assert.equal(queue.size + visible.size + end.residentAndReservedBytes, 0);
  assert.equal(end.started, end.disposed);
  assert.equal(report.staleAttachments, 0);
  assert.ok(report.peakTiles <= manager.options.maxTiles);
  assert.ok(report.peakPending <= manager.options.maxConcurrent);
  assert.ok(report.peakReservedBytes <= manager.options.maxBytes);
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.env.REGIONAL_CATALOG;
  const catalog = file ? JSON.parse(readFileSync(file, 'utf8')) : fixture();
  const samples = process.env.REGIONAL_ROUTE
    ? JSON.parse(readFileSync(process.env.REGIONAL_ROUTE, 'utf8'))
    : undefined;
  const laps = Number(process.env.REGIONAL_LAPS ?? 1);
  console.log(
    JSON.stringify(
      {
        source: file ? catalog.revision : 'synthetic',
        sectors: catalog.tiles.length,
        simulated: true,
        predictive: await drive(catalog, { laps, samples }),
        proximity: await drive(catalog, { laps, samples, lookAheadSeconds: 0 }),
        extended: await drive(catalog, { laps, samples, lookAheadSeconds: 5 }),
        slow: await drive(catalog, { laps, samples, KiBps: 640 }),
      },
      null,
      2
    )
  );
}
