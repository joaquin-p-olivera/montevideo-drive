// Pure streaming planner/scheduler, independent of THREE and the legacy world.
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
  require(catalog?.kind === 'regional-world' && catalog.schemaVersion === 1 &&
    HASH.test(catalog.revision) && grid?.schemaVersion === worldGrid.schemaVersion &&
    grid.crs === worldGrid.crs && equal(grid.anchor, worldGrid.anchor) &&
    grid.tileSizeMeters === worldGrid.tileSizeMeters &&
    grid.processingHaloMeters === worldGrid.processingHaloMeters &&
    catalog.verticalReference === 'native-municipal-lidar-z; datum unverified' &&
    catalog.axes === 'GLB east, up, -north' && Array.isArray(catalog.tiles),
    'Invalid regional world catalog/frame');
  const tiles = new Map(), buildings = new Set();
  for (const t of catalog.tiles) {
    require(Array.isArray(t.index) && t.index.length === 2 && t.index.every(Number.isSafeInteger) &&
      t.id === tileId(...t.index) && !tiles.has(t.id) &&
      equal(t.bounds, tileBounds(...t.index)) && equal(t.origin, [t.bounds[0], t.bounds[1], 0]),
      'Invalid tile identity/frame: ' + t.id);
    require(Object.keys(t.assets || {}).length === LAYERS.length, 'Invalid layer count');
    for (const layer of LAYERS) {
      const a = t.assets[layer];
      require(a && HASH.test(a.sha256) && a.path === 'assets/' + a.sha256 + '.glb' &&
        Number.isSafeInteger(a.bytes) && a.bytes >= 20, 'Invalid asset: ' + t.id + '/' + layer);
    }
    require(Array.isArray(t.buildingIds) && Array.isArray(t.buildingDependencies) &&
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
      require(owner && owner !== t && !seen.has(dep.tile) && Array.isArray(dep.ids) &&
        dep.ids.length > 0 && new Set(dep.ids).size === dep.ids.length &&
        dep.ids.every(id => owner.buildingIds.includes(id)), 'Invalid building dependency: ' + t.id);
      seen.add(dep.tile);
    }
  }
  return tiles;
}

function boxDistance(t, x, y) {
  const [w, s, e, n] = t.bounds;
  return Math.hypot(Math.max(w - x, 0, x - e), Math.max(s - y, 0, y - n));
}

export function planSelection(tiles, east, north, { radius = 80, maxTiles = 9,
    maxBytes = 32 * 1024 * 1024 } = {}) {
  require(Number.isFinite(radius) && radius >= 0 && radius <= 8 * worldGrid.tileSizeMeters &&
    Number.isSafeInteger(maxTiles) && maxTiles > 0 &&
    Number.isSafeInteger(maxBytes) && maxBytes > 0, 'Invalid streaming limits');
  const [ix, iy] = tileAt(east, north);
  const owner = tileId(ix, iy);
  const span = Math.ceil(radius / worldGrid.tileSizeMeters) + 1;
  const candidates = [];
  for (let x = ix - span; x <= ix + span; x++) for (let y = iy - span; y <= iy + span; y++) {
    const t = tiles.get(tileId(x, y));
    if (t && (t.id === owner || (radius > 0 && boxDistance(t, east, north) <= radius))) candidates.push(t);
  }
  candidates.sort((a, b) => Number(b.id === owner) - Number(a.id === owner) ||
    boxDistance(a, east, north) - boxDistance(b, east, north) || a.id.localeCompare(b.id));
  const active = [], skipped = [], tasks = new Map();
  let bytes = 0;
  function add(map, tile, layer, ids = null) {
    const key = keyOf(tile.id, layer), old = map.get(key);
    if (old) {
      if (layer === 'buildings') {
        const visible = old.ids === null || ids === null ? null : [...new Set([...old.ids, ...ids])];
        map.set(key, { ...old, ids: visible });
      }
    } else map.set(key, { key, tile, layer, asset: tile.assets[layer], ids });
  }
  for (const t of candidates) {
    if (active.length >= maxTiles) { skipped.push(t.id); continue; }
    const next = new Map(tasks);
    for (const layer of LAYERS) add(next, t, layer);
    // Only the owner's building layer, never its terrain/props; no recursive dependency loop.
    for (const dep of t.buildingDependencies) add(next, tiles.get(dep.tile), 'buildings', dep.ids);
    const total = [...next.values()].reduce((n, task) => n + task.asset.bytes, 0);
    if (total > maxBytes) { skipped.push(t.id); continue; }
    bytes = total;
    active.push(t.id);
    for (const [key, task] of next) tasks.set(key, task);
  }
  return { owner, active, skipped, tasks, bytes, missing: !tiles.has(owner) };
}

export class StreamManager {
  constructor(catalog, adapter, options = {}) {
    this.tiles = validateCatalog(catalog);
    this.adapter = adapter;
    this.options = { radius: 80, maxTiles: 9, maxBytes: 32 * 1024 * 1024, maxConcurrent: 2, ...options };
    require(Number.isSafeInteger(this.options.maxConcurrent) && this.options.maxConcurrent > 0,
      'Invalid concurrency limit');
    this.selection = { active: [], skipped: [], tasks: new Map(), bytes: 0, missing: true, owner: null };
    this.loaded = new Map();
    this.pending = new Map();
    this.errors = new Map();
    this.closed = false;
    this.metrics = { started: 0, completed: 0, disposed: 0, cancelled: 0 };
  }
  update(east, north) {
    if (this.closed) return;
    this.selection = planSelection(this.tiles, east, north, this.options);
    const desired = this.selection.tasks;
    for (const [key, entry] of this.pending) {
      if (!desired.has(key) && !entry.controller.signal.aborted) {
        entry.controller.abort(); this.metrics.cancelled++;
      }
    }
    for (const [key, entry] of this.loaded) {
      if (!desired.has(key)) {
        this.loaded.delete(key); this.release(entry.resource);
      } else this.adapter.visibility?.(entry.resource, desired.get(key));
    }
    for (const key of this.errors.keys()) if (!desired.has(key)) this.errors.delete(key);
    this.pump();
  }
  release(resource) { this.adapter.dispose(resource); this.metrics.disposed++; }
  retry() { this.errors.clear(); this.pump(); }
  snapshot() {
    return { owner: this.selection.owner, active: [...this.selection.active], skipped: [...this.selection.skipped],
      missing: this.selection.missing, desired: [...this.selection.tasks.keys()],
      loaded: [...this.loaded.keys()], pending: [...this.pending.keys()],
      errors: Object.fromEntries(this.errors),
      desiredBytes: this.selection.bytes,
      residentAndReservedBytes: [...this.loaded.values(), ...this.pending.values()]
        .reduce((sum, e) => sum + e.task.asset.bytes, 0),
      ...this.metrics };
  }
  notify() { this.adapter.change?.(this.snapshot()); }
  pump() {
    if (this.closed) return;
    let reserved = this.snapshot().residentAndReservedBytes;
    for (const [key, task] of this.selection.tasks) {
      if (this.pending.size >= this.options.maxConcurrent) break;
      if (this.loaded.has(key) || this.pending.has(key) || this.errors.has(key)) continue;
      if (reserved + task.asset.bytes > this.options.maxBytes) continue;
      reserved += task.asset.bytes;
      const controller = new AbortController();
      this.pending.set(key, { task, controller });
      this.metrics.started++;
      this.load(key, task, controller);
    }
    this.notify();
  }
  async load(key, task, controller) {
    let resource;
    try {
      resource = await this.adapter.load(task, controller.signal);
      const desired = this.selection.tasks.get(key);
      if (this.closed || controller.signal.aborted || !desired) {
        this.release(resource); resource = undefined; return;
      }
      this.adapter.attach(resource, desired);
      this.adapter.visibility?.(resource, desired);
      this.loaded.set(key, { task, resource });
      resource = undefined;
      this.metrics.completed++;
    } catch (error) {
      if (resource !== undefined) this.release(resource);
      if (!this.closed && !controller.signal.aborted && this.selection.tasks.has(key))
        this.errors.set(key, String(error?.message || error));
    } finally {
      this.pending.delete(key);
      this.pump();
    }
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    for (const entry of this.pending.values()) if (!entry.controller.signal.aborted) {
      entry.controller.abort(); this.metrics.cancelled++;
    }
    for (const entry of this.loaded.values()) this.release(entry.resource);
    this.loaded.clear();
    this.errors.clear();
    this.selection = { active: [], skipped: [], tasks: new Map(), bytes: 0, missing: true, owner: null };
    this.notify();
  }
}
