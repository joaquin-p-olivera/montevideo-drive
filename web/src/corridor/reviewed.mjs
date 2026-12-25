import { decodeEstimates, decodeArchitecture, buildArchitecture } from './street-architecture.mjs';
import { openingTrim, bindWalls } from './street-lod.mjs';
import * as Geo from '../geometry/index.js';

function check(ok) {
  if (!ok) throw Error('Invalid reviewed corridor facades');
}

function raw(value) {
  check(typeof value === 'string');
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(value);
  const str = atob(value);
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i);
  return bytes;
}

// The dictionary contains raw float32 or RGBA words. Every output word
// costs at least one input byte, so expansion is bounded by four.
function unpack(value) {
  if (typeof value === 'string') return raw(value);
  check(Array.isArray(value) && value.length === 2);
  const palette = new Uint32Array(raw(value[0]).buffer);
  check(palette.length > 0 && palette.length <= 65536);
  const bytes = raw(value[1]);
  const indices = palette.length <= 256 ? bytes : new Uint16Array(bytes.buffer);
  const result = new Uint32Array(indices.length);
  for (let i = 0; i < indices.length; i++) {
    check(indices[i] < palette.length);
    result[i] = palette[indices[i]];
  }
  return new Uint8Array(result.buffer);
}

async function verify(bytes, pin) {
  check(bytes.byteLength === pin.bytes && pin.bytes <= 2 * 1024 ** 2);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  check(Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('') === pin.sha256);
  return JSON.parse(new TextDecoder().decode(bytes));
}

export async function decodeReviewed(bytes, pin, catalog) {
  const data = await verify(bytes, pin);
  check(
    data.kind === 'regional-playable-facades' &&
      data.schemaVersion === 1 &&
      data.visualOnly === true &&
      data.catalog === catalog.revision
  );
  return decodeTiles(data.tiles, pin, catalog);
}

function decodeShell(building) {
  const shell = new Float32Array(unpack(building.shell).buffer);
  const { sourceTriangles, removed } = building;
  if (removed !== undefined) {
    check(Number.isSafeInteger(sourceTriangles) && Array.isArray(removed) && removed.length > 0);
    check(
      removed.every(
        (n, i) => Number.isSafeInteger(n) && n >= 0 && n < sourceTriangles && (!i || n > removed[i - 1])
      )
    );
    check(shell.length || removed.length < sourceTriangles);
  } else check(shell.length && sourceTriangles === undefined);
  check(shell.length % 9 === 0 && shell.every(Number.isFinite));
  return { shell, sourceTriangles, removed };
}

function decodeTiles(entries, pin, catalog) {
  const tiles = new Map();
  const walls = new Map();
  let near = 0;
  for (const entry of entries) {
    const tile = catalog.tiles.find((t) => t.id === entry.id);
    check(
      tile &&
        !tiles.has(entry.id) &&
        tile.assets.buildings.sha256 === entry.buildingsSha256 &&
        JSON.stringify(tile.origin) === JSON.stringify(entry.origin)
    );
    const owners = new Map();
    for (const building of entry.buildings) {
      check(tile.buildingIds.includes(building.id) && !owners.has(building.id) && building.parts.length);
      const parts = building.parts.map((part) => {
        const position = new Float32Array(unpack(part.position).buffer);
        const color = unpack(part.color);
        check(
          position.length &&
            position.length % 12 === 0 &&
            position.every(Number.isFinite) &&
            color.length === (position.length / 3) * 4 &&
            part.roughness >= 0 &&
            part.roughness <= 1
        );
        const lod = part.lod ?? 'near';
        check(typeof part.wall === 'string' && (lod === 'near' || lod === 'far'));
        const prior = walls.get(part.wall);
        if (prior) check(prior.owner === building.id && prior.lod === lod);
        else {
          walls.set(part.wall, { owner: building.id, lod });
          if (lod === 'near') near++;
        }
        return { ...part, position, color };
      });
      const architecture = decodeArchitecture(building.architecture ?? [], parts, raw);
      owners.set(building.id, { ...decodeShell(building), parts, architecture });
    }
    tiles.set(tile.id, owners);
  }
  check(walls.size);
  return { tiles, count: walls.size, near, bytes: pin.bytes };
}

async function readBytes(url, pin, signal, compressed = true) {
  check(Number.isSafeInteger(pin.bytes) && pin.bytes > 0 && pin.bytes <= 2 * 1024 ** 2);
  const response = await fetch(url, { signal });
  check(response.ok);
  const body =
    !compressed || /gzip/i.test(response.headers.get('Content-Encoding') || '')
      ? response.body
      : response.body.pipeThrough(new DecompressionStream('gzip'));
  const reader = body.getReader();
  const bytes = new Uint8Array(pin.bytes);
  let offset = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value.length > bytes.length - offset) {
      await reader.cancel();
      throw Error('Oversized facade payload');
    }
    bytes.set(value, offset);
    offset += value.length;
  }
  check(offset === pin.bytes);
  return bytes;
}

export async function streetIndex(url, pin, catalog, includeEstimates = true) {
  const index = await verify(
    await readBytes(
      new URL('streets/index.json?v=' + pin.sha256, url),
      pin,
      AbortSignal.timeout(5000),
      false
    ),
    pin
  );
  check(
    index.kind === 'regional-street-facades' &&
      index.visualOnly === true &&
      [1, 2].includes(index.schemaVersion) &&
      index.catalog === catalog.revision
  );
  const ids = new Set(catalog.tiles.map((t) => t.id));
  const descriptors = new Map();
  for (const row of index.tiles) {
    check(
      ids.delete(row.id) &&
        /^[0-9a-f]{64}$/.test(row.sha256) &&
        Number.isSafeInteger(row.bytes) &&
        row.bytes > 0 &&
        row.bytes <= 384 * 1024 &&
        Number.isSafeInteger(row.walls) &&
        row.walls > 0 &&
        (index.schemaVersion === 1 ||
          (Number.isSafeInteger(row.near) && row.near >= 0 && row.near <= row.walls))
    );
    descriptors.set(row.id, row);
  }
  if (includeEstimates && index.estimates) {
    const available = new Set(catalog.tiles.map((t) => t.id));
    for (const row of index.estimates) {
      const measured = descriptors.get(row.id);
      check(
        available.delete(row.id) &&
          /^[0-9a-f]{64}$/.test(row.sha256) &&
          Number.isSafeInteger(row.bytes) &&
          row.bytes > 0 &&
          row.bytes <= 384 * 1024 &&
          Number.isSafeInteger(row.walls) &&
          row.walls > 0 &&
          Number.isSafeInteger(row.buildings) &&
          row.buildings > 0 &&
          row.buildings <= row.walls &&
          Number.isSafeInteger(row.shared) &&
          row.shared >= 0 &&
          row.shared <= Math.min(row.buildings, measured?.buildings ?? 0)
      );
      descriptors.set(row.id, {
        id: row.id,
        measured,
        estimate: row,
        buildings: (measured?.buildings ?? 0) + row.buildings - row.shared,
        bytes: (measured?.bytes ?? 0) + row.bytes,
      });
    }
  }
  return descriptors;
}

async function packet(url, pin, signal) {
  const timeout = AbortSignal.timeout(5000);
  const bytes = await readBytes(
    new URL('streets/' + pin.sha256 + '.json.gz', url),
    pin,
    AbortSignal.any([timeout, signal])
  );
  return verify(bytes, pin);
}

async function measuredOwners(url, tile, pin, signal) {
  const entry = await packet(url, pin, signal);
  const result = decodeTiles([entry], pin, { tiles: [tile] });
  check(
    result.count === pin.walls &&
      result.near === (pin.near ?? pin.walls) &&
      entry.buildings.length === pin.buildings
  );
  return result.tiles.get(tile.id);
}

// Estimate patches contain the union of both sets of shell cuts. Only
// install them after verifying the matching measured packet and all owners.
export function mergeEstimates(tile, asset, packet, measured) {
  check(
    packet.kind === 'regional-street-estimates' &&
      packet.schemaVersion === 1 &&
      packet.id === tile.id &&
      packet.buildingsSha256 === tile.assets.buildings.sha256 &&
      JSON.stringify(packet.origin) === JSON.stringify(tile.origin) &&
      packet.measuredSha256 === (asset.measured?.sha256 ?? null) &&
      packet.buildings.length === asset.estimate.buildings
  );
  const entries = new Map(measured);
  const seen = new Set();
  for (const owner of measured.values()) for (const p of owner.parts) seen.add(p.wall);
  const before = seen.size;
  const owners = new Set(tile.buildingIds);
  for (const b of packet.buildings) {
    const original = measured.get(b.id);
    check(
      owners.delete(b.id) &&
        b.removed &&
        (!original?.removed ||
          (original.sourceTriangles === b.sourceTriangles &&
            original.removed.every((i) => b.removed.includes(i))))
    );
    const estimates = decodeEstimates(b.plans, raw, seen);
    entries.set(b.id, { parts: [], architecture: new Map(), ...original, ...decodeShell(b), estimates });
  }
  check(entries.size === asset.buildings && seen.size - before === asset.estimate.walls);
  return entries;
}

export async function streetTile(url, { tile, asset }, signal, onEstimateFailure) {
  if (!asset.estimate) return measuredOwners(url, tile, asset, signal);
  const measured = asset.measured ? await measuredOwners(url, tile, asset.measured, signal) : new Map();
  try {
    return mergeEstimates(tile, asset, await packet(url, asset.estimate, signal), measured);
  } catch (error) {
    signal.throwIfAborted();
    if (!onEstimateFailure || !measured.size) throw error;
    onEstimateFailure(error);
    return measured;
  }
}

export async function loadReviewed(url, pin, catalog) {
  try {
    const bytes = await readBytes(
      new URL('reviewed.json.gz?v=' + pin.sha256, url),
      pin,
      AbortSignal.timeout(5000)
    );
    return await decodeReviewed(bytes, pin, catalog);
  } catch (error) {
    console.warn('Using the original corridor buildings', error);
    return null;
  }
}

// Keep the exact source node for collision queries. Only its draw indices
// are replaced, and only while its building is visible to the stream.
export function reviewedBuilding(node, detail, origin) {
  const group = new Geo.Assembly();
  group.position.copy(origin);
  group.name = 'reviewed-' + node.name;
  const shell = new Geo.Streams().setAttribute('position', new Geo.Attribute(detail.shell, 3));
  shell.computeVertexNormals();
  const info = node.geometry.attributes.aInfo;
  const values = new Uint16Array(shell.attributes.position.count * 4);
  for (let i = 0; i < values.length; i += 4) values.set(info.array.subarray(0, 4), i);
  shell.setAttribute('aInfo', new Geo.Attribute(values, 4));
  const backing = new Geo.Part(shell, node.material);
  backing.castShadow = backing.receiveShadow = true;
  group.add(backing);
  for (const part of detail.parts) group.add(surface(part, part.wall + '/' + part.material));
  return group;
}

function surface(part, name) {
  const geometry = new Geo.Streams();
  geometry.setAttribute('position', new Geo.Attribute(part.position, 3));
  geometry.setAttribute(
    'color',
    new Geo.Attribute(
      Float32Array.from(part.color, (x) => x / 255),
      4
    )
  );
  const indices = [];
  for (let i = 0; i < part.position.length / 3; i += 4) indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new Geo.Part(
    geometry,
    new Geo.Finish({
      side: Geo.doubleSide,
      roughness: part.roughness,
      metalness: part.material === 'metal' ? 0.9 : 0,
    })
  );
  mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// Street packages are only active for fully resident tiles. Batch all
// eligible owners after excluding the separately reviewed buildings.
export function streetBatch(entries, origin) {
  const group = new Geo.Assembly();
  group.position.copy(origin);
  if (!entries.size) return group;
  const finishes = new Map();
  const walls = new Map();
  const batches = [];
  let length = 0;
  for (const entry of entries.values()) {
    length += entry.shell.length;
    const extra = [];
    for (const [wall, plan] of [...(entry.architecture ?? []), ...(entry.estimates ?? [])]) {
      const [x, , z, u, v, w] = plan.plane;
      walls.set(wall, {
        minX: Math.min(x, x + w * u),
        maxX: Math.max(x, x + w * u),
        minZ: Math.min(z, z + w * v),
        maxZ: Math.max(z, z + w * v),
        active: false,
      });
      extra.push(...buildArchitecture(plan, entry.estimates?.has(wall)));
    }
    for (const part of entry.parts.concat(extra)) {
      const key = part.material + '/' + part.roughness;
      if (!finishes.has(key)) finishes.set(key, []);
      finishes.get(key).push(part);
    }
  }
  if (length) {
    const positions = new Float32Array(length);
    const info = new Uint16Array((length / 3) * 4);
    let offset = 0;
    for (const [node, entry] of entries) {
      positions.set(entry.shell, offset);
      const value = node.geometry.attributes.aInfo.array.subarray(0, 4);
      for (let i = offset; i < offset + entry.shell.length; i += 3) info.set(value, (i / 3) * 4);
      offset += entry.shell.length;
    }
    const shell = new Geo.Streams().setAttribute('position', new Geo.Attribute(positions, 3));
    shell.setAttribute('aInfo', new Geo.Attribute(info, 4));
    shell.computeVertexNormals();
    const backing = new Geo.Part(shell, entries.keys().next().value.material);
    backing.castShadow = backing.receiveShadow = true;
    group.add(backing);
  }
  const trim = openingTrim(entries);
  if (trim) {
    const key = trim.material + '/' + trim.roughness;
    if (!finishes.has(key)) finishes.set(key, []);
    finishes.get(key).push(trim);
  }
  const changes = (part) => part === trim || (part.close !== null && walls.has(part.wall));
  for (const [key, parts] of finishes) {
    const position = new Float32Array(parts.reduce((sum, part) => sum + part.position.length, 0));
    const color = new Uint8Array((position.length / 3) * 4);
    let start = 0;
    const spans = [];
    if (walls.size) parts.sort((a, b) => Number(changes(a)) - Number(changes(b)));
    for (const part of parts) {
      if (part === trim) {
        for (const row of trim.ranges.values()) {
          for (const [a, b] of row.spans)
            spans.push({ wall: row, close: true, start: start / 3 + a, end: start / 3 + b });
        }
      } else if (changes(part))
        spans.push({
          wall: walls.get(part.wall),
          close: !!part.close,
          start: start / 3,
          end: (start + part.position.length) / 3,
        });
      position.set(part.position, start);
      color.set(part.color, (start / 3) * 4);
      start += part.position.length;
    }
    const mesh = surface({ ...parts[0], position, color }, 'streets/' + key);
    if (spans.length) batches.push({ geometry: mesh.geometry, spans });
    group.add(mesh);
  }
  if (trim) for (const [wall, row] of trim.ranges) walls.set(wall, row);
  if (walls.size) group.updateTrim = bindWalls(walls, batches);
  return group;
}
