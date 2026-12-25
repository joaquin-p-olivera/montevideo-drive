import { reviewedBuilding, streetBatch, streetTile } from './reviewed.mjs';
import * as Geo from '../geometry/index.js';
import { StreamManager } from '../world/streaming.mjs';
import { tileAt, tileId, toRenderPosition } from '../world/grid.mjs';
import { createLayerMemory } from './memory.mjs';
import { decodePacked, frameSlots, packedBatch } from './stream17.mjs';
import { CorridorPrefetch } from './prefetch.mjs';

const nameOf = (node) => node.userData.name || node.name;
const identity = new Geo.Pose();

// The exporter shares each prop prototype among hundreds of placed nodes.
// Flatten their transforms once per GLB, without baking the render origin.
function instanceProps(group) {
  const batches = new Map();
  group.updateMatrixWorld(true);
  group.traverse((node) => {
    if (!node.isMesh) return;
    const key = node.geometry.id + '/' + node.material.id;
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(node);
  });
  if (!batches.size) return;
  group.clear();
  for (const nodes of batches.values()) {
    const first = nodes[0];
    const mesh = new Geo.Batch(first.geometry, first.material, nodes.length);
    mesh.name = first.name;
    mesh.userData.prototype = first.userData.prototype ?? first.parent?.userData.prototype;
    nodes.forEach((node, i) => mesh.setMatrixAt(i, node.matrixWorld));
    group.add(mesh);
  }
}

// The corridor GLBs have a single untextured finish and indexed, tile-local
// buildings. Retain the source nodes for collision tests and ownership, but
// draw a single mesh. Future, differently styled GLBs keep their own meshes.
function batchBuildings(layer, reviewed) {
  const { group } = layer,
    nodes = group.children;
  const material = nodes[0]?.material;
  // A textured facade is safe only when the entire layer shares the
  // very same shader, textures and uniforms.
  const compatible = (m) =>
    m === material ||
    (!material.map &&
      m instanceof Geo.Finish &&
      !m.map &&
      m.color.equals(material.color) &&
      m.side === material.side &&
      m.roughness === material.roughness &&
      m.metalness === material.metalness);
  if (
    !(material instanceof Geo.Finish) ||
    nodes.length < 2 ||
    !nodes.every(
      (n) =>
        n.isMesh &&
        !n.children.length &&
        n.matrix.equals(identity) &&
        n.geometry.index &&
        compatible(n.material)
    )
  )
    return;
  const geometry = (layer.packed ? packedBatch : Geo.combine)(nodes.map((n) => n.geometry));
  if (!geometry) return;
  const batch = new Geo.Part(geometry, material);
  batch.position.copy(group.position);
  batch.castShadow = nodes[0].castShadow;
  batch.receiveShadow = nodes[0].receiveShadow;
  group.visible = false;
  // The invisible source has a fixed render origin. Avoid recomputing the
  // transforms of hundreds of collision nodes on every render pass.
  group.traverse((n) => {
    n.matrixAutoUpdate = n.matrixWorldAutoUpdate = false;
  });
  const root = new Geo.Assembly();
  root.name = group.name;
  root.add(group, batch);
  layer.root = root;
  layer.batch = geometry;
  const entries = reviewed?.tiles.get(layer.task.tile.id);
  if (entries) {
    layer.replacements = new Map();
    for (const node of nodes) {
      const detail = entries.get(nameOf(node));
      if (!detail || !node.geometry.attributes.aInfo) continue;
      const replacement = reviewedBuilding(node, detail, group.position);
      layer.replacements.set(node, replacement);
      root.add(replacement);
      node.userData.reviewed = true;
    }
  }
}

function visibility(layer, task, force = false) {
  if (task.layer !== 'buildings') return;
  const ids = task.ids;
  if (
    !force &&
    (layer.ids === ids ||
      (ids && layer.ids && ids.length === layer.ids.length && ids.every((id, i) => id === layer.ids[i])))
  )
    return;
  layer.ids = ids;
  const filter = ids && new Set(ids);
  const g = layer.batch;
  let offset = 0,
    count = 0;
  for (const node of layer.group.children) {
    node.visible = !filter || filter.has(nameOf(node));
    if (!g) continue;
    const replacement = layer.replacements?.get(node);
    if (replacement) replacement.visible = node.visible;
    else if (node.visible) {
      const src = node.geometry.index.array;
      // Only suppress clipped triangles in the visual batch. The source
      // index buffer remains intact for collision and later eviction.
      const removed = layer.streetNodes?.get(node);
      let start = 0;
      if (removed) {
        for (const triangle of removed) {
          for (let i = start; i < triangle * 3; i++) g.index.array[count++] = src[i] + offset;
          start = triangle * 3 + 3;
        }
      }
      // Legacy packets replace the entire building.
      if (removed !== null) {
        for (let i = start; i < src.length; i++) g.index.array[count++] = src[i] + offset;
      }
    }
    offset += node.geometry.attributes.position.count;
  }
  if (g) {
    g.setDrawRange(0, count);
    g.index.needsUpdate = true;
  }
}

async function readLayer(url, compressed, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw Error('HTTP ' + response.status);
  // Browsers already decode Content-Encoding. Static hosts can also serve
  // .gz as an opaque file. In both cases the catalog hashes the original GLB.
  if (compressed && !/gzip/i.test(response.headers.get('Content-Encoding') || '')) {
    const plain = response.body.pipeThrough(new DecompressionStream('gzip'), { signal });
    return new Response(plain).arrayBuffer();
  }
  return response.arrayBuffer();
}

export function createStream({
  catalog,
  url,
  scene,
  origin,
  ground,
  options = {},
  reviewed,
  streetFacades,
  onAttach,
  onDetach,
  ultra = false,
  onMounted,
  onTiming,
}) {
  const base = new URL(url, globalThis.location?.href);
  const loader = new Geo.AssetReader();
  const memory = createLayerMemory();
  const compressed = catalog.compression === 'gzip';
  let eyeEast, eyeNorth;
  function updateTrim(layer) {
    const [east, north] = layer.source.tile.origin;
    layer.closeWalls = layer.root.updateTrim(eyeEast - east, north - eyeNorth);
  }
  let downloadedFiles = 0,
    downloadedBytes = 0;
  const slot = frameSlots((task) => {
    const owner = manager.tiles.get(manager.selection.owner);
    if (task.tile === owner && task.layer !== 'props') return 0;
    if (task.layer === 'buildings' && owner?.buildingDependencies.some((d) => d.tile === task.tile.id))
      return 0;
    if (task.tile === owner) return 1;
    return task.layer === 'props' ? 3 : 2;
  });
  function timed(task, phase, fn) {
    if (!onTiming) return fn();
    const at = performance.now();
    try {
      return fn();
    } finally {
      onTiming(phase, performance.now() - at, task);
    }
  }
  function style(layer, task) {
    const { group } = layer;
    group.name = task.key;
    group.userData.origin = task.tile.origin;
    if (task.layer === 'terrain')
      group.traverse((n) => {
        if (n.isMesh) n.material.color.set(0x8f967e);
      });
    if (task.layer === 'props' && !layer.packed) instanceProps(group);
    group.position.fromArray(toRenderPosition(...task.tile.origin, origin));
    group.updateMatrixWorld(true);
    if (task.layer === 'buildings') {
      const names = new Set(group.children.map(nameOf));
      if (!task.tile.buildingIds.every((id) => names.has(id))) throw Error('Faltan edificios del catálogo');
    }
    layer.task = task;
    onAttach?.(group, task);
  }
  const manager = new StreamManager(
    catalog,
    {
      async load(task, signal) {
        if (task.layer === 'facades') {
          try {
            let estimateFallback = false;
            const entries = await streetTile(base, task, signal, (error) => {
              console.warn('Keeping measured street geometry', task.tile.id, error);
              estimateFallback = true;
            });
            downloadedFiles += task.asset.measured && !estimateFallback ? 2 : 1;
            downloadedBytes += estimateFallback ? task.asset.measured.bytes : task.asset.bytes;
            return { source: task, entries, estimateFallback };
          } catch (error) {
            signal.throwIfAborted();
            console.warn('Keeping original corridor geometry', task.tile.id, error);
            return { source: task, fallback: true };
          }
        }
        const start = performance.now();
        const src = new URL(task.asset.path + (compressed ? '.gz' : ''), base);
        const bytes = await readLayer(src, compressed, signal);
        onTiming?.('fetch', performance.now() - start, task);
        downloadedFiles++;
        downloadedBytes += bytes.byteLength;
        signal.throwIfAborted();
        if (bytes.byteLength !== task.asset.bytes) throw Error('Tamaño de GLB incorrecto');
        const hashing = performance.now();
        const sha = await crypto.subtle.digest('SHA-256', bytes);
        if (
          Array.from(new Uint8Array(sha), (b) => b.toString(16).padStart(2, '0')).join('') !==
          task.asset.sha256
        )
          throw Error('SHA-256 de GLB incorrecto');
        onTiming?.('hash', performance.now() - hashing, task);
        if (ultra) await slot(task, signal);
        signal.throwIfAborted();
        const decoding = performance.now();
        const packed = ultra && decodePacked(bytes, catalog.revision, task.layer);
        const group = packed || (await loader.parseAsync(bytes, '')).scene;
        onTiming?.('decode', performance.now() - decoding, task);
        const layer = { group, root: group, source: task, packed: !!packed };
        // Once decoded, always return cancelled work to the manager for
        // disposal. Do not expose partial layers to collision or rendering.
        if (!signal.aborted) prefetch.observe(performance.now() - start);
        if (ultra) {
          try {
            await slot(task, signal);
            if (signal.aborted) return layer;
            timed(task, 'style', () => style(layer, task));
            if (task.layer === 'buildings') {
              await slot(task, signal);
              if (signal.aborted) return layer;
              timed(task, 'batch', () => batchBuildings(layer, reviewed));
            }
            await slot(task, signal);
          } catch (error) {
            manager.release(layer);
            throw error;
          }
        }
        return layer;
      },
      attach(layer, task) {
        if (task.layer === 'facades') {
          if (layer.fallback) return;
          const buildings = manager.loaded.get(task.tile.id + '/buildings')?.resource;
          if (!buildings?.batch) return;
          const entries = new Map();
          for (const node of buildings.group.children) {
            const entry = layer.entries.get(nameOf(node));
            // A reviewed wall owns the whole clipped backing shell.
            if (!entry || buildings.replacements?.has(node) || !node.geometry.attributes.aInfo) continue;
            if (entry.removed && entry.sourceTriangles * 3 !== node.geometry.index.count) {
              layer.entries = null;
              layer.fallback = true;
              return;
            }
            entries.set(node, entry);
          }
          const root = streetBatch(entries, buildings.group.position);
          const additions = new Map(Array.from(entries, ([node, entry]) => [node, entry.removed ?? null]));
          layer.entries = null;
          layer.root = root;
          if (root.updateTrim) updateTrim(layer);
          layer.additions = additions;
          layer.measured = [];
          layer.estimated = [];
          for (const [node, entry] of entries) {
            if (entry.parts.length) layer.measured.push(nameOf(node));
            if (entry.estimates) layer.estimated.push(nameOf(node));
          }
          layer.buildings = buildings;
          buildings.streetNodes = additions;
          visibility(buildings, { layer: 'buildings', ids: buildings.ids }, true);
          onMounted?.(root, task);
          memory.retain(root);
          scene.add(root);
          return;
        }
        const { group } = layer;
        if (!ultra) {
          timed(task, 'style', () => style(layer, task));
          if (task.layer === 'buildings') timed(task, 'batch', () => batchBuildings(layer, reviewed));
        }
        visibility(layer, task);
        timed(task, 'ground', () => ground?.attach(group, task));
        timed(task, 'mount', () => {
          onMounted?.(layer.root, task);
          memory.retain(layer.root);
          scene.add(layer.root);
        });
      },
      visibility,
      dispose({ group, root, task, source, buildings }) {
        if (source.layer === 'facades') {
          if (root) {
            buildings.streetNodes = null;
            if (manager.loaded.has(source.tile.id + '/buildings')) {
              visibility(buildings, { layer: 'buildings', ids: buildings.ids }, true);
            }
            memory.release(memory.retain(root));
          }
          return;
        }
        timed(source, 'dispose', () => {
          try {
            if (task) {
              ground?.detach(group, task);
              onDetach?.(group, task);
            }
          } finally {
            // Idempotent retain also covers aborted parses and attach failures.
            memory.release(memory.retain(root));
          }
        });
      },
    },
    {
      radius: 145,
      ...options,
      facades: streetFacades,
      maxBytes: (options.maxBytes ?? 32 * 1024 ** 2) - (reviewed?.bytes ?? 0),
    }
  );
  const prefetch = new CorridorPrefetch(manager, ultra);

  function groundReady(id) {
    return manager.loaded.has(id + '/terrain') && manager.loaded.has(id + '/streets');
  }
  function driveReady(id) {
    return (
      groundReady(id) &&
      manager.loaded.has(id + '/buildings') &&
      manager.tiles.get(id).buildingDependencies.every((dep) => manager.loaded.has(dep.tile + '/buildings'))
    );
  }
  return {
    update(east, north, velocity, nowMs) {
      eyeEast = east;
      eyeNorth = north;
      const changed = prefetch.update(east, north, velocity, nowMs);
      if (streetFacades && changed) {
        for (const { resource } of manager.loaded.values()) {
          if (resource.root?.updateTrim) updateTrim(resource);
        }
      }
      return changed;
    },
    ready: (east, north) => driveReady(tileId(...tileAt(east, north))),
    snapshot() {
      const state = manager.snapshot(),
        id = state.owner;
      const drive = driveReady(id);
      return {
        ...state,
        ...(streetFacades && {
          closeWalls: [...manager.loaded.values()].reduce(
            (n, { resource }) => n + (resource.closeWalls ?? 0),
            0
          ),
          streetBuildings: [...manager.loaded.values()].flatMap(({ resource }) =>
            [...(resource.additions?.keys() ?? [])].map(nameOf)
          ),
          measuredBuildings: [...manager.loaded.values()].flatMap(({ resource }) => resource.measured ?? []),
          estimatedBuildings: [...manager.loaded.values()].flatMap(
            ({ resource }) => resource.estimated ?? []
          ),
          estimateFallbacks: [...manager.loaded.values()].filter(({ resource }) => resource.estimateFallback)
            .length,
          streetFallbacks: [...manager.loaded.values()].filter(({ resource }) => resource.fallback).length,
        }),
        ...(reviewed && {
          reviewedBytes: reviewed.bytes,
          reviewedBuildings: [...manager.loaded.values()].flatMap(({ resource }) =>
            [...(resource.replacements?.entries() ?? [])]
              .filter(([node, mesh]) => node.userData.reviewed && mesh.visible)
              .map(([node]) => nameOf(node))
          ),
        }),
        groundReady: groundReady(id),
        driveReady: drive,
        ready: drive && manager.loaded.has(id + '/props'),
        downloadedFiles,
        downloadedBytes,
        memory: memory.snapshot(),
      };
    },
    retry: () => manager.retry(),
    async close() {
      manager.close();
      // An in-flight Geo.AssetReader.parseAsync cannot be aborted. The manager
      // will dispose its output in finally, even after scheduling stops.
      while (manager.pending.size) await new Promise((resolve) => setTimeout(resolve, 10));
    },
  };
}
