// Pure streaming planner/scheduler, independent of rendering and the legacy world.
import { worldGrid, tileAt, tileId, tileBounds } from './grid.mjs';

export const LAYERS = Object.freeze(['terrain', 'streets', 'buildings', 'props']);
const HASH = /^[a-f0-9]{64}$/;
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const keyOf = (id, layer) => id + '/' + layer;

function require(condition, message) {
  if (!condition) throw new Error(message);
}

export function validateCatalog(catalog) {
  const grid = catalog?.grid;
  require(catalog?.kind === 'regional-world' &&
    catalog.schemaVersion === 1 &&
    HASH.test(catalog.revision) &&
    grid?.schemaVersion === worldGrid.schemaVersion &&
    grid.crs === worldGrid.crs &&
    equal(grid.anchor, worldGrid.anchor) &&
    grid.tileSizeMeters === worldGrid.tileSizeMeters &&
    grid.processingHaloMeters === worldGrid.processingHaloMeters &&
    catalog.verticalReference === 'native-municipal-lidar-z; datum unverified' &&
    catalog.axes === 'GLB east, up, -north' &&
    Array.isArray(catalog.tiles), 'Invalid regional world catalog/frame');
  const tiles = new Map(),
    buildings = new Set();
  for (const t of catalog.tiles) {
    require(Array.isArray(t.index) &&
      t.index.length === 2 &&
      t.index.every(Number.isSafeInteger) &&
      t.id === tileId(...t.index) &&
      !tiles.has(t.id) &&
      equal(t.bounds, tileBounds(...t.index)) &&
      equal(t.origin, [t.bounds[0], t.bounds[1], 0]), 'Invalid tile identity/frame: ' + t.id);
    require(Object.keys(t.assets || {}).length === LAYERS.length, 'Invalid layer count');
    for (const layer of LAYERS) {
      const a = t.assets[layer];
      require(a &&
        HASH.test(a.sha256) &&
        a.path === 'assets/' + a.sha256 + '.glb' &&
        Number.isSafeInteger(a.bytes) &&
        a.bytes >= 20, 'Invalid asset: ' + t.id + '/' + layer);
    }
    require(Array.isArray(t.buildingIds) &&
      Array.isArray(t.buildingDependencies) &&
      Array.isArray(t.missingBuildingReferences), 'Invalid building metadata');
    for (const id of t.buildingIds) {
      require(typeof id === 'string' && id && !buildings.has(id), 'Duplicate building ID: ' + id);
      buildings.add(id);
    }
    tiles.set(t.id, t);
  }
  for (const t of tiles.values()) {
    const seen = new Set();
    for (const dep of t.buildingDependencies) {
      const owner = tiles.get(dep.tile);
      require(owner &&
        owner !== t &&
        !seen.has(dep.tile) &&
        Array.isArray(dep.ids) &&
        dep.ids.length > 0 &&
        new Set(dep.ids).size === dep.ids.length &&
        dep.ids.every((id) => owner.buildingIds.includes(id)), 'Invalid building dependency: ' + t.id);
      seen.add(dep.tile);
    }
  }
  return tiles;
}

function boxDistance(t, x, y) {
  const [w, s, e, n] = t.bounds;
  return Math.hypot(Math.max(w - x, 0, x - e), Math.max(s - y, 0, y - n));
}

// Distance to a bounded forward path, not to an unbounded velocity vector.
function pathDistance(t, x, y, dx, dy) {
  const [w, s, e, n] = t.bounds;
  // Slab intersection, including a stationary axis.
  let lo = 0,
    hi = 1;
  for (const [p, d, min, max] of [
    [x, dx, w, e],
    [y, dy, s, n],
  ]) {
    if (d === 0) {
      if (p < min || p > max) {
        lo = 1;
        hi = 0;
      }
    } else {
      lo = Math.max(lo, Math.min((min - p) / d, (max - p) / d));
      hi = Math.min(hi, Math.max((min - p) / d, (max - p) / d));
    }
  }
  if (lo <= hi) return 0;
  const l2 = dx * dx + dy * dy;
  if (!l2) return boxDistance(t, x, y);
  return Math.min(
    boxDistance(t, x, y),
    boxDistance(t, x + dx, y + dy),
    ...[
      [w, s],
      [w, n],
      [e, s],
      [e, n],
    ].map(([cx, cy]) => {
      const u = Math.max(0, Math.min(1, ((cx - x) * dx + (cy - y) * dy) / l2));
      return Math.hypot(cx - x - u * dx, cy - y - u * dy);
    })
  );
}

export function planSelection(
  tiles,
  east,
  north,
  {
    radius = 80,
    maxTiles = 9,
    maxBytes = 32 * 1024 * 1024,
    velocity = [0, 0],
    lookAheadSeconds = 3,
    maxLookAheadMeters = 192,
    near = null,
    facades = null,
  } = {}
) {
  require(Number.isFinite(radius) &&
    radius >= 0 &&
    radius <= 8 * worldGrid.tileSizeMeters &&
    Number.isSafeInteger(maxTiles) &&
    maxTiles > 0 &&
    Number.isSafeInteger(maxBytes) &&
    maxBytes > 0 &&
    Array.isArray(velocity) &&
    velocity.length === 2 &&
    velocity.every(Number.isFinite) &&
    Number.isFinite(lookAheadSeconds) &&
    lookAheadSeconds >= 0 &&
    lookAheadSeconds <= 10 &&
    Number.isFinite(maxLookAheadMeters) &&
    maxLookAheadMeters >= 0 &&
    maxLookAheadMeters <= 4 * worldGrid.tileSizeMeters, 'Invalid streaming limits');
  const speed = Math.hypot(...velocity);
  const length = radius > 0 ? Math.min(speed * lookAheadSeconds, maxLookAheadMeters) : 0;
  const [dx, dy] = speed ? velocity.map((v) => (v / speed) * length) : [0, 0];
  const [ix, iy] = tileAt(east, north);
  const owner = tileId(ix, iy);
  const span = Math.ceil((radius + length) / worldGrid.tileSizeMeters) + 1;
  const candidates = [];
  for (let x = ix - span; x <= ix + span; x++)
    for (let y = iy - span; y <= iy + span; y++) {
      const t = tiles.get(tileId(x, y));
      if (t && (t.id === owner || (radius > 0 && pathDistance(t, east, north, dx, dy) <= radius)))
        candidates.push(t);
    }
  candidates.sort(
    (a, b) =>
      Number(b.id === owner) - Number(a.id === owner) ||
      // Keep the current neighborhood ahead of speculative requests under pressure.
      Number(boxDistance(b, east, north) <= radius) - Number(boxDistance(a, east, north) <= radius) ||
      boxDistance(a, east, north) - boxDistance(b, east, north) ||
      a.id.localeCompare(b.id)
  );
  const active = [],
    skipped = [],
    tasks = new Map();
  let bytes = 0;
  function add(map, tile, layer, ids = null) {
    const key = keyOf(tile.id, layer),
      old = map.get(key);
    if (old) {
      if (layer === 'buildings') {
        const visible = old.ids === null || ids === null ? null : [...new Set([...old.ids, ...ids])];
        map.set(key, { ...old, ids: visible });
      }
    } else map.set(key, { key, tile, layer, asset: tile.assets[layer], ids });
  }
  for (const t of candidates) {
    if (active.length >= maxTiles) {
      skipped.push(t.id);
      continue;
    }
    const next = new Map(tasks);
    for (const layer of LAYERS) add(next, t, layer);
    // Only the owner's building layer, never its terrain/props; no recursive dependency loop.
    for (const dep of t.buildingDependencies) add(next, tiles.get(dep.tile), 'buildings', dep.ids);
    const total = [...next.values()].reduce((n, task) => n + task.asset.bytes, 0);
    if (total > maxBytes) {
      skipped.push(t.id);
      continue;
    }
    bytes = total;
    active.push(t.id);
    for (const [key, task] of next) tasks.set(key, task);
  }
  // Keep base coverage and crossing dependencies ahead of optional detail.
  const detail = active.includes(owner) && near?.get(owner);
  if (detail && bytes + detail.bytes <= maxBytes) {
    const key = keyOf(owner, 'near');
    tasks.set(key, { key, tile: tiles.get(owner), layer: 'near', asset: detail, ids: null });
    bytes += detail.bytes;
  }
  // Keep the previous measured admission order across the whole selection.
  // Only then spend spare bytes on estimate-only tiles and mixed upgrades.
  if (facades) {
    for (const id of active) {
      const row = facades.get(id);
      const asset = row?.estimate ? row.measured : row;
      if (!asset) continue;
      require(Number.isSafeInteger(asset.bytes) && asset.bytes > 0, 'Invalid facade budget');
      if (bytes + asset.bytes > maxBytes) continue;
      const key = keyOf(id, 'facades');
      tasks.set(key, { key, tile: tiles.get(id), layer: 'facades', asset, ids: null });
      bytes += asset.bytes;
    }
    for (const id of active) {
      const asset = facades.get(id);
      if (!asset?.estimate) continue;
      const key = keyOf(id, 'facades');
      if (asset.measured && !tasks.has(key)) continue;
      const extra = asset.bytes - (asset.measured?.bytes ?? 0);
      require(Number.isSafeInteger(extra) &&
        extra > 0 &&
        extra === asset.estimate.bytes, 'Invalid estimate budget');
      if (bytes + extra > maxBytes) continue;
      tasks.set(key, { key, tile: tiles.get(id), layer: 'facades', asset, ids: null });
      bytes += extra;
    }
  }
  return {
    owner,
    active,
    skipped,
    tasks,
    bytes,
    missing: !tiles.has(owner),
    predicted: active.filter((id) => boxDistance(tiles.get(id), east, north) > radius),
    lookAheadMeters: length,
  };
}

// Snapshot identity separately from visibility (building IDs can change in place).
// Play recreates its budget object but uses a content-addressed filename.
// Composite near/facade packets without a digest are stable catalog objects.
function version(task, revision) {
  const { tile, layer, asset } = task;
  return {
    revision: task.revision ?? revision,
    sector: tile?.id ?? tile?.file,
    layer,
    content: asset.sha256 ?? tile?.file ?? asset,
    bytes: asset.bytes,
  };
}

function matches(a, b) {
  return (
    a.revision === b.revision &&
    a.sector === b.sector &&
    a.layer === b.layer &&
    a.content === b.content &&
    a.bytes === b.bytes
  );
}

// Both the regional GLB planner and Play's irregular survey cells supply
// ordered tasks. Keep cancellation, reservation and resource lifetime shared.
export class ResourceWindow {
  constructor(adapter, options) {
    this.adapter = adapter;
    this.options = options;
    require(Number.isSafeInteger(this.options.maxConcurrent) &&
      this.options.maxConcurrent > 0, 'Invalid concurrency limit');
    this.selection = { active: [], skipped: [], tasks: new Map(), bytes: 0, missing: true, owner: null };
    this.loaded = new Map();
    this.pending = new Map();
    this.errors = new Map();
    this.generations = new Map();
    this.closed = false;
    this.metrics = { started: 0, completed: 0, disposed: 0, cancelled: 0 };
  }
  apply(selection) {
    if (this.closed) return;
    this.selection = selection;
    // A fresh object identifies each transition, including A -> B -> A.
    // Keep cancelled work reserved until its adapter actually settles.
    for (const [key, generation] of this.generations) {
      const next = selection.tasks.get(key);
      if (next && matches(generation, version(next, selection.revision))) {
        const resident = this.loaded.get(key);
        if (resident) this.adapter.visibility?.(resident.resource, next);
        continue;
      }
      this.generations.delete(key);
      this.errors.delete(key);
      const pending = this.pending.get(key);
      if (pending && !pending.controller.signal.aborted) {
        pending.controller.abort();
        this.metrics.cancelled++;
      }
      const resident = this.loaded.get(key);
      if (resident) {
        this.loaded.delete(key);
        this.release(resident.resource);
      }
    }
    for (const [key, task] of selection.tasks)
      if (!this.generations.has(key)) this.generations.set(key, version(task, selection.revision));
    this.pump();
  }
  release(resource) {
    this.adapter.dispose(resource);
    this.metrics.disposed++;
  }
  retry() {
    this.errors.clear();
    this.pump();
  }
  snapshot() {
    return {
      owner: this.selection.owner,
      active: [...this.selection.active],
      skipped: [...this.selection.skipped],
      predicted: this.selection.predicted ?? [],
      lookAheadMeters: this.selection.lookAheadMeters ?? 0,
      missing: this.selection.missing,
      desired: [...this.selection.tasks.keys()],
      loaded: [...this.loaded.keys()],
      pending: [...this.pending.keys()],
      errors: Object.fromEntries(this.errors),
      desiredBytes: this.selection.bytes,
      residentAndReservedBytes: [...this.loaded.values(), ...this.pending.values()].reduce(
        (sum, e) => sum + e.reservedBytes,
        0
      ),
      ...this.metrics,
    };
  }
  notify() {
    this.adapter.change?.(this.snapshot());
  }
  pump() {
    if (this.closed) return;
    let reserved = this.snapshot().residentAndReservedBytes;
    for (const [key, task] of this.selection.tasks) {
      if (this.pending.size >= this.options.maxConcurrent) break;
      if (this.loaded.has(key) || this.pending.has(key) || this.errors.has(key)) continue;
      if (task.layer === 'facades' && !this.loaded.has(keyOf(task.tile.id, 'buildings'))) continue;
      // A caller may reuse the descriptor while an aborted load is still draining.
      // Account for the admitted generation through disposal, including residency.
      const generation = this.generations.get(key);
      if (!generation || !matches(generation, version(task, this.selection.revision))) continue;
      const reservedBytes = generation.bytes;
      if (reserved + reservedBytes > this.options.maxBytes) continue;
      reserved += reservedBytes;
      const controller = new AbortController();
      this.pending.set(key, { task, controller, reservedBytes });
      this.metrics.started++;
      this.load(key, task, controller, generation);
    }
    this.notify();
  }
  async load(key, task, controller, generation) {
    const current = () =>
      !this.closed && !controller.signal.aborted && this.generations.get(key) === generation;
    let resource;
    try {
      resource = await this.adapter.load(task, controller.signal);
      const desired = this.selection.tasks.get(key);
      if (!current() || !desired || !matches(generation, version(desired, this.selection.revision))) {
        this.release(resource);
        resource = undefined;
        return;
      }
      this.adapter.attach(resource, desired);
      this.adapter.visibility?.(resource, desired);
      this.loaded.set(key, { task, resource, reservedBytes: generation.bytes });
      resource = undefined;
      this.metrics.completed++;
    } catch (error) {
      if (resource !== undefined) this.release(resource);
      if (current()) this.errors.set(key, String(error?.message || error));
    } finally {
      this.pending.delete(key);
      this.pump();
    }
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    for (const entry of this.pending.values())
      if (!entry.controller.signal.aborted) {
        entry.controller.abort();
        this.metrics.cancelled++;
      }
    for (const entry of this.loaded.values()) this.release(entry.resource);
    this.loaded.clear();
    this.generations.clear();
    this.errors.clear();
    this.selection = { active: [], skipped: [], tasks: new Map(), bytes: 0, missing: true, owner: null };
    this.notify();
  }
}

export class StreamManager extends ResourceWindow {
  constructor(catalog, adapter, options = {}) {
    super(adapter, { radius: 80, maxTiles: 9, maxBytes: 32 * 1024 * 1024, maxConcurrent: 2, ...options });
    this.tiles = validateCatalog(catalog);
    this.revision = catalog.revision;
  }
  update(east, north, velocity = [0, 0]) {
    if (this.closed) return;
    const selection = planSelection(this.tiles, east, north, { ...this.options, velocity });
    this.apply({ ...selection, revision: this.revision });
  }
}
