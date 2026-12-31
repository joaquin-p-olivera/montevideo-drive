import { ResourceWindow } from '../world/streaming.mjs';
import { sectorIndex } from '../world/sector-window.mjs';
import { decodeCityBuffer } from '../data.js';

const base = './babylon/sectors/';
async function binary(name, signal) {
  const r = await fetch(base + name, { signal });
  if (!r.ok) throw Error('No se pudo cargar ' + name);
  return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

export async function loadCore() {
  const r = await fetch(base + 'index.json', { cache: 'no-cache' });
  if (!r.ok) throw Error('Falta el índice de Buceo');
  const manifest = await r.json();
  const [core, outer, field, reflectance] = await Promise.all([
    binary(manifest.core),
    manifest.backdrop ? binary(manifest.backdrop).catch(() => null) : null,
    manifest.horizon ? binary(manifest.horizon).catch(() => null) : null,
    manifest.reflectance ? binary(manifest.reflectance).catch(() => null) : null,
  ]);
  const city = decodeCityBuffer(manifest, core);
  if (reflectance?.byteLength === 2 * city.arrays.height.length)
    city.reflectance = new Uint8Array(reflectance);
  if (outer) city.perimeter = new Float32Array(outer);
  if (field?.byteLength === 4 * city.size[0] * city.size[1]) city.horizonBytes = new Uint8Array(field);
  return city;
}

// Positions and normals are stored in east/north/up metres. The adapter is
// shared by all cells, including long triangles that cross a grid edge.
export function geometry(tile, buffer) {
  const raw = new Float32Array(buffer);
  if (raw.length !== 7 * (tile.roof + tile.mark)) throw Error('Sector incompleto ' + tile.file);
  const groups = [];
  let k = 0;
  for (const kind of ['roof', 'mark']) {
    const count = tile[kind];
    if (!count) continue;
    const positions = new Float32Array(count * 3),
      normals = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2),
      colors = new Float32Array(count * 4);
    const indices = count <= 65535 ? new Uint16Array(count) : new Uint32Array(count);
    for (let j = 0; j < count; j++, k += 7) {
      const x = raw[k],
        y = raw[k + 1],
        z = raw[k + 2] + (kind === 'mark' ? 0.008 : 0);
      positions[j * 3] = x + 116;
      positions[j * 3 + 1] = z - 15;
      positions[j * 3 + 2] = 188 - y;
      normals[j * 3] = raw[k + 3];
      normals[j * 3 + 1] = raw[k + 5];
      normals[j * 3 + 2] = -raw[k + 4];
      const flat = Math.abs(raw[k + 5]) > 0.6;
      uv[j * 2] = (flat || Math.abs(raw[k + 4]) > 0.6 ? x : -y) / 3;
      uv[j * 2 + 1] = (flat ? y : z) / 3;
      const yellow = raw[k + 6],
        tone = kind === 'mark' ? 0.86 : 1;
      colors[j * 4] = yellow ? 0.88 : tone;
      colors[j * 4 + 1] = yellow ? 0.62 : tone;
      colors[j * 4 + 2] = yellow ? 0.12 : tone;
      colors[j * 4 + 3] = 1;
      indices[j] = j;
    }
    groups.push({ kind, positions, normals, uv, colors, indices });
  }
  return groups;
}

// Position, normal, RGBA, UV and the index. This counts decoded source
// arrays, separately from Babylon buffers, compressed transfer and JS heap.
function decodedBytes(tile) {
  return [tile.roof, tile.mark].reduce((sum, n) => sum + n * (48 + (n <= 65535 ? 2 : 4)), 0);
}

export function sectorCache(
  index,
  attach,
  detach,
  fetchBuffer = binary,
  { maxConcurrent = 6, maxBytes = 16 * 1024 * 1024 } = {}
) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw RangeError('Invalid sector budget');
  const nearby = sectorIndex(index);
  const retry = new Map();
  let early = 0;
  let errors = 0,
    released = 0,
    required = [],
    waiters = [];
  const queue = new ResourceWindow(
    {
      async load(task, signal) {
        return { data: await fetchBuffer(task.key, signal) };
      },
      attach(resource, task) {
        const groups = geometry(task.tile, resource.data);
        if (attach) resource.handle = attach(groups, task.tile);
        else resource.groups = groups;
        resource.data = null;
      },
      dispose(resource) {
        if (resource.handle != null) {
          detach(resource.handle);
          released++;
        }
      },
      change() {
        for (const [file, message] of queue.errors) {
          if (retry.has(file)) continue;
          errors++;
          retry.set(file, Date.now() + 3000);
          console.warn('[Buceo]', file, message);
        }
        const notify = waiters;
        waiters = [];
        for (const resolve of notify) resolve();
      },
    },
    { maxConcurrent, maxBytes }
  );

  // Start transfers while Babylon builds the actors. Hand the same resources
  // and in-flight queue to the scene once the materials exist. No second fetch.
  function connect(mount, release) {
    if (attach || queue.closed) throw Error('Sector cache already connected or closed');
    attach = mount;
    detach = release;
    for (const { resource, task } of queue.loaded.values()) {
      resource.handle = attach(resource.groups, task.tile);
      resource.groups = null;
      early++;
    }
  }
  // Retain only already-loaded roofs and markings at takeoff. They are
  // strictly lower priority than the current view, including its prefetch.
  let landing;
  function select(center, range, drone = false) {
    if (!drone) landing = undefined;
    else landing ??= required.filter((key) => queue.loaded.has(key));
    const tasks = new Map();
    required = [];
    let bytes = 0;
    // Keep the existing 36 m prefetch and 65 m eviction margins. Only
    // retention is optional. Never trade visible coverage for a byte cap.
    for (const { tile, distance } of nearby(center.x - 116, 188 - center.z, range + 65)) {
      const key = tile.file;
      const asset = { bytes: decodedBytes(tile) };
      if (distance > range + 36 && (!queue.loaded.has(key) || bytes + asset.bytes > maxBytes)) continue;
      if (distance <= range) required.push(key);
      bytes += asset.bytes;
      tasks.set(key, { key, tile, asset });
    }
    if (landing) {
      for (const key of landing) {
        const task = queue.loaded.get(key)?.task;
        if (!task || tasks.has(key) || bytes + task.asset.bytes > maxBytes) continue;
        tasks.set(key, task);
        bytes += task.asset.bytes;
      }
    }
    for (const [key, until] of retry) {
      if (!tasks.has(key) || until <= Date.now()) {
        retry.delete(key);
        queue.errors.delete(key);
      }
    }
    // A camera movement within the same settled neighborhood only changes
    // distances. Keep the new required set for ready(), skip queue bookkeeping.
    if (
      !queue.pending.size &&
      !queue.errors.size &&
      tasks.size === queue.loaded.size &&
      [...tasks.keys()].every((key) => queue.loaded.has(key))
    )
      return;
    queue.options.maxBytes = Math.max(maxBytes, bytes);
    queue.apply({ tasks, bytes, active: [...tasks.keys()], skipped: [] });
  }
  async function ready() {
    // Follow the latest focus even when selection changes during the wait.
    while (
      [...queue.selection.tasks.keys()].some((key) => !queue.loaded.has(key) && !queue.errors.has(key))
    ) {
      await new Promise((resolve) => waiters.push(resolve));
    }
    if (required.some((key) => !queue.loaded.has(key))) throw Error('Faltan sectores visibles de Buceo');
  }
  function stats() {
    const snapshot = queue.snapshot();
    return {
      sectors: index.length,
      readyBeforeConnect: early,
      downloads: snapshot.completed,
      released,
      errors,
      loaded: queue.loaded.size,
      pending: queue.pending.size,
      queued: snapshot.desired.filter(
        (key) => !queue.pending.has(key) && !queue.loaded.has(key) && !queue.errors.has(key)
      ).length,
      cancelled: snapshot.cancelled,
      decodedAndReservedBytes: snapshot.residentAndReservedBytes,
      overBudgetBytes: Math.max(0, snapshot.desiredBytes - maxBytes),
    };
  }
  return { connect, select, ready, stats, close: () => queue.close() };
}
