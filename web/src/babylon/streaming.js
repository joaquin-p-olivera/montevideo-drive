import { cascadeCulling } from './cascade-culling.js';
import { distant } from './horizon.js';
import { sectorCache } from './sectors.js';
import { wallFaces, blockers } from './occlusion.js';
import { bindCameraBounds, cameraBounds, splitDense } from './spatial.js';
import { Mesh, SubMesh, VertexData } from '@babylonjs/core';

const reach = [105, 157, 218, 260, 157];

export function initialSectors(index, player, level) {
  const queue = sectorCache(index);
  queue.select({ x: player.x + 116, z: 188 - player.y }, reach[level]);
  return queue;
}

// Keep thin trim close to the observer. Only large occluders enter the outer ring.
const massing = new Set([
  'wall',
  'brick',
  'plaster',
  'tower',
  'roof',
  'columns',
  'plinth',
  'lime',
  'boundary',
  'fieldstone',
  'concrete',
  'balcony-slab',
]);
export function sunlightRange(level, altitude) {
  const width = [63, 78, 94, 106, 78][level] + (level > 0 && altitude > 14 ? 30 : 0);
  return { width, reach: Math.max(52, Math.ceil(width * 0.74)) };
}

const reflectionReach = [39, 63, 95, 115, 63];
const skipShadow = new Set([
  'ground',
  'sea',
  'sand',
  'grass',
  'road',
  'road_concrete',
  'mark',
  'shop-glass',
  'balcony-rail',
  'shelter-pane',
]);
const skipReflection = new Set([
  'verge-grass',
  'hedge-sprays',
  'ground',
  'sea',
  'sand',
  'grass',
  'road',
  'road_concrete',
  'contact',
  'mark',
  'npc-contact',
]);

// The common grid and downloaded groups share residency rules. Create
// Babylon meshes (and thus GPU buffers) only within the residency envelope.
// Cell ownership is by first vertex, visibility by the actual bounds so a
// long roof / road triangle cannot disappear halfway across a cell edge.
function describe({ g, materials }) {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  const p = g.positions;
  for (let i = 0; i < p.length; i += 3) {
    left = Math.min(left, p[i]);
    right = Math.max(right, p[i]);
    top = Math.min(top, p[i + 2]);
    bottom = Math.max(bottom, p[i + 2]);
  }
  const bytes =
    p.byteLength +
    g.normals.byteLength +
    g.indices.byteLength +
    g.uv.byteLength +
    g.colors.byteLength +
    (g.uv2?.byteLength ?? 0);
  return { left, right, top, bottom, g, materials, bytes, mesh: null, backdrop: distant(g.kind) };
}

export function upload(scene, { g, materials, split, cameraBoxes }) {
  const mesh = new Mesh(g.kind, scene);
  const data = new VertexData();
  data.positions = g.positions;
  data.normals = g.normals;
  data.indices = g.indices;
  data.uvs = g.uv;
  if (g.uv2) data.uvs2 = g.uv2;
  data.colors = g.colors;
  data.applyToMesh(mesh);
  if (split) {
    mesh.releaseSubMeshes();
    SubMesh.CreateFromIndices(0, 0, split, mesh);
    SubMesh.CreateFromIndices(0, split, g.indices.length - split, mesh);
  }
  mesh.material = materials.get(g.kind);
  mesh.receiveShadows = !distant(g.kind);
  mesh.freezeWorldMatrix();
  if (cameraBoxes) bindCameraBounds(mesh, cameraBoxes);
  return mesh;
}

// Retain the detailed tier through a short reversal. A shell coming back
// from the far side stays visible until the detailed tier has arrived.
export function visibleTile(kind, d2, range, detail, enabled, volume) {
  const pad = volume && enabled ? 12 : 0;
  if (kind === 'distant-city')
    return d2 <= range ** 2 && d2 > (detail - 18 + (volume && enabled === false ? 12 : 0)) ** 2;
  return d2 <= (range + pad) ** 2;
}

export function streaming(
  scene,
  sources,
  shadow,
  mirror,
  {
    volume = false,
    fullCasters = false,
    restoreShadows,
    smoothUploads = false,
    clipSun = false,
    spatial = false,
    landingBudget = 96 * 1024 * 1024,
  } = {}
) {
  const detailRadius = (level) => reach[level] + (volume && level > 0 ? 16 : 0);
  const tiles = sources.map(describe);
  // Initial CPU sources stay available for remounting even outside the
  // residency window. Downloaded roof/paint sectors join the list later.
  const sourceGeometryBytes = tiles.reduce((total, tile) => total + tile.bytes, 0);
  const walls = [],
    activeWalls = [];
  let splitTiles = 0;
  if (spatial) {
    for (const tile of tiles) {
      tile.split = splitDense(tile.g, tile);
      tile.cameraBoxes = cameraBounds(tile);
      if (tile.split) splitTiles++;
      if (tile.g.kind === 'brick' || tile.g.kind === 'plaster') {
        tile.faces = wallFaces(tile.g);
        if (tile.faces.length) walls.push(tile);
      }
    }
  }
  const dynamicReflection = scene.meshes.filter(
    (m) => !skipReflection.has(m.name) && !m.name.startsWith('npc-lamp') && !m.name.startsWith('hub')
  );
  const shadowMap = shadow.getShadowMap();
  const culling = fullCasters ? null : cascadeCulling(shadow, clipSun);
  const outerRadius = shadow.numCascades > 1 ? shadow.shadowMaxZ + 12 : 0;
  const casterRadius = shadow.getLight?.().shadowFrustumSize > 63 ? 70 : 52;
  const dynamicCasters = shadowMap.renderList.slice();
  let activeTiles = 0,
    residentTiles = 0,
    uploadedTiles = 0,
    evictedTiles = 0,
    residentBytes = 0,
    residentTriangles = 0;
  let remote,
    focus,
    compactIndexBytesSaved = 0,
    backdropTiles = 0;
  // Pin a single return view, never the path travelled by a bus or drone.
  // Small meshes first: each Babylon upload has a fixed setup cost.
  const landing = new Set();
  let landingBytes = 0,
    returning = false,
    dispersing = false,
    reused = 0;
  function release(tile) {
    if (landing.delete(tile)) landingBytes -= tile.bytes;
    if (!tile.mesh) return;
    // Babylon 9.40 clears values but leaves keys in both long-lived lookup
    // tables. Streaming assigns fresh IDs on every return. Remove only the
    // vacated slots, never a live geometry (including index zero).
    const { uniqueId, geometry, material } = tile.mesh;
    const geometryId = geometry?.uniqueId;
    tile.mesh.dispose(false, false);
    // Velocity history is owned by a shared material, not the disposed mesh.
    // A remount gets a new uniqueId and starts with its current transform.
    const history = material?.prePassConfiguration?.previousWorldMatrices;
    if (history) delete history[uniqueId];
    const geometries = scene._geometriesByUniqueId;
    if (geometries && geometryId != null && geometries[geometryId] === undefined)
      delete geometries[geometryId];
    if (material?.meshMap && material.meshMap[uniqueId] === undefined) delete material.meshMap[uniqueId];
    tile.mesh = null;
    tile.enabled = undefined;
    evictedTiles++;
    residentTiles--;
    residentBytes -= tile.bytes;
    if (tile.g.indices.BYTES_PER_ELEMENT === 2) compactIndexBytesSaved -= tile.g.indices.byteLength;
    residentTriangles -= tile.g.indices.length / 3;
  }
  // Network completions can arrive in separate tasks between two frames.
  // Rebuild visibility once before submission, or at the explicit ready barrier.
  let dirty = false,
    refreshes = 0,
    streamMs = 0,
    uploadMs = 0;
  function flush() {
    if (dirty && !scene.isDisposed) render(focus.center, focus.level);
  }
  function connect(index, source, early) {
    remote?.close();
    remote = early ?? sectorCache(index);
    remote.connect(
      (groups) => {
        const batch = groups.map((g) => describe(source(g)));
        tiles.push(...batch);
        dirty = true;
        if (focus && (!spatial || !smoothUploads)) queueMicrotask(flush);
        return batch;
      },
      (batch) => {
        // An eviction alone can invalidate both queues, even if nothing arrives.
        if (focus && batch.length) dirty = true;
        for (const tile of batch) {
          release(tile);
          tiles.splice(tiles.indexOf(tile), 1);
        }
      }
    );
    if (!early) scene.onDisposeObservable.addOnce(remote.close);
  }
  function select(center, level, altitude = 0, drone = false) {
    const flying = smoothUploads && drone;
    if (flying && !focus?.flying) {
      returning = false;
      reused = 0;
      const candidates = tiles.filter((tile) => tile.mesh && tile.enabled && !tile.backdrop);
      candidates.sort((a, b) => a.bytes - b.bytes);
      for (const tile of candidates) {
        if (landingBytes + tile.bytes > landingBudget) break;
        landing.add(tile);
        landingBytes += tile.bytes;
      }
    } else if (!flying && focus?.flying) {
      returning = true;
      reused = 0;
    }
    const span = sunlightRange(level, altitude);
    const light = shadow.getLight?.();
    if (light && light.shadowFrustumSize !== span.width) light.shadowFrustumSize = span.width;
    const dx = focus ? center.x - focus.center.x : 0;
    const dz = focus ? center.z - focus.center.z : 0;
    const distance = Math.hypot(dx, dz);
    // A bus-to-bus jump can replace hundreds of meshes while the car
    // remains pinned. Retire only the unpinned area, in bounded batches.
    if (smoothUploads && residentTiles > 64 && distance > 48) dispersing = true;
    const lead = smoothUploads && !flying && distance > 0 && distance < 24 ? 12 / distance : 0;
    focus = {
      center: { x: center.x, z: center.z },
      level,
      span,
      flying,
      lookX: center.x + dx * lead,
      lookZ: center.z + dz * lead,
    };
    remote?.select(center, detailRadius(level), flying);
    render(center, level);
    if (!flying && landing.size) {
      landing.clear();
      landingBytes = 0;
    }
  }
  const pending = [],
    retiring = [];
  function mount(tile) {
    const { g, bytes } = tile;
    const start = performance.now();
    tile.mesh = upload(scene, tile);
    uploadMs += performance.now() - start;
    culling?.track(tile.mesh);
    uploadedTiles++;
    residentTiles++;
    residentBytes += bytes;
    if (g.indices.BYTES_PER_ELEMENT === 2) compactIndexBytesSaved += g.indices.byteLength;
    residentTriangles += g.indices.length / 3;
  }
  // Only speculative uploads are spread across frames. Visible geometry
  // always mounts immediately, even on a teleport or a late sector arrival.
  function prefetch() {
    // Disable immediately, then free a few buffers per frame rather than
    // disposing a whole block on the same simulation step. Give both
    // queues a chance even if a single mesh exceeds the time budget.
    const start = performance.now();
    const refreshing = dirty;
    flush();
    for (let i = 0; i < (returning || dispersing ? 12 : 4) && retiring.length; i++) {
      release(retiring.pop());
      if (performance.now() - start >= 0.6) break;
    }
    if (!retiring.length) returning = dispersing = false;
    // Skip speculative work if late sector arrivals already used the budget.
    if (refreshing && performance.now() - start >= 1) return;
    for (let i = 0; i < 4 && pending.length; i++) {
      const tile = pending.pop();
      mount(tile);
      tile.mesh.setEnabled(false);
      tile.enabled = false;
      if (performance.now() - start >= 1) break;
    }
  }
  function render(center, level) {
    dirty = false;
    refreshes++;
    const start = performance.now();
    // Rebuild against current bounds, dropping detached or stale sectors.
    pending.length = retiring.length = 0;
    let retained = 0;
    const batchRelease = returning || dispersing;
    // Share the old 96 MiB return + 32 MiB retirement envelopes. On a
    // jump, otherwise unused space can absorb one block of disabled tiles
    // instead of disposing hundreds of Babylon meshes in a single frame.
    const releaseBudget = batchRelease ? 128 * 1024 * 1024 - landingBytes : 8 * 1024 * 1024;
    const { x, z } = center;
    const mirrorRange = reflectionReach[level];
    const reflect = dynamicReflection.slice(),
      casters = dynamicCasters.slice();
    activeTiles = backdropTiles = 0;
    for (const tile of tiles) {
      const d2 =
        Math.max(0, tile.left - x, x - tile.right) ** 2 + Math.max(0, tile.top - z, z - tile.bottom) ** 2;
      const { g, backdrop } = tile;
      const range = backdrop ? 685 : g.kind === 'sea' || g.kind === 'sand' ? 285 : detailRadius(level);
      // A short prefetch ring ahead of reveal, plus hysteresis so backing
      // up or turning near a threshold doesn't churn the same GPU buffers.
      if (!tile.mesh) {
        if (d2 > (range + 22) ** 2) continue;
        if (smoothUploads && d2 > range ** 2) {
          // Prioritize the next 12 m along the direction of travel. Keep
          // the real ring unchanged and keep close side streets in play.
          const ahead = Math.hypot(
            Math.max(0, tile.left - focus.lookX, focus.lookX - tile.right),
            Math.max(0, tile.top - focus.lookZ, focus.lookZ - tile.bottom)
          );
          tile.margin = (Math.sqrt(d2) + ahead) * 0.5 - range;
          pending.push(tile);
          continue;
        }
        mount(tile);
      } else if (d2 > (range + 48) ** 2) {
        // Re-selecting rebuilds this queue so turning back can reuse the
        // mesh. Bound both the backlog and its memory, including teleports.
        if (focus.flying && landing.has(tile)) {
          if (tile.enabled) tile.mesh.setEnabled(false);
          tile.enabled = false;
          continue;
        }
        if (
          smoothUploads &&
          (batchRelease || d2 < (range + 85) ** 2) &&
          retiring.length < (batchRelease ? 1536 : 64) &&
          retained + tile.bytes <= releaseBudget
        ) {
          if (tile.enabled) tile.mesh.setEnabled(false);
          tile.enabled = false;
          retiring.push(tile);
          retained += tile.bytes;
        } else release(tile);
        continue;
      }
      // Stop drawing each shell as its detailed facade cell arrives.
      const active = visibleTile(g.kind, d2, range, detailRadius(level), tile.enabled, volume);
      if (returning && active && !tile.enabled && landing.has(tile)) reused++;
      if (tile.enabled !== active) {
        tile.mesh.setEnabled(active);
        tile.enabled = active;
      }
      if (!active) continue;
      activeTiles++;
      if (backdrop) {
        backdropTiles++;
        continue;
      }
      if (
        d2 < casterRadius ** 2
          ? !skipShadow.has(g.kind)
          : d2 < Math.max(focus.span.reach, outerRadius) ** 2 &&
            (massing.has(g.kind) || g.kind.startsWith('panel-'))
      )
        casters.push(tile.mesh);
      if (d2 < mirrorRange ** 2 && !skipReflection.has(g.kind)) reflect.push(tile.mesh);
    }
    if (!retiring.length) dispersing = false;
    if (pending.length) pending.sort((a, b) => b.margin - a.margin);
    activeWalls.length = 0;
    for (const tile of walls) if (tile.enabled) activeWalls.push(tile);
    shadowMap.renderList = casters;
    // Streaming snapshots the original casters before pedestrian imports finish.
    restoreShadows?.();
    mirror.renderList = reflect;
    streamMs += performance.now() - start;
  }
  return {
    select,
    receivers: culling?.receivers,
    restoreCounts: culling?.restoreCounts,
    blockers: (eye, planes) => blockers(activeWalls, eye, planes),
    prefetch: smoothUploads ? prefetch : undefined,
    work: () => ({
      sourceGeometryBytes,
      residentTiles,
      landingBytes,
      reused,
      residentBytes,
      uploadedTiles,
      evictedTiles,
      queuedUploads: pending.length,
      queuedReleases: retiring.length,
      refreshes,
      streamMs,
      uploadMs,
    }),
    connect,
    async ready() {
      await remote?.ready();
      flush();
    },
    stats: () => ({
      shadowPasses: culling?.stats(),
      network: remote?.stats(),
      tiles: tiles.length,
      splitTiles,
      refreshes,
      activeTiles,
      backdropTiles,
      residentTiles,
      uploadedTiles,
      queuedUploads: pending.length,
      queuedReleases: retiring.length,
      evictedTiles,
      residentBytes,
      residentTriangles,
      compactIndexBytesSaved,
    }),
  };
}
