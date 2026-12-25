import * as Geo from '../geometry/index.js';

function check(ok) {
  if (!ok) throw Error('Invalid reviewed corridor facades');
}

function unpack(value) {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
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

function decodeTiles(entries, pin, catalog) {
  const tiles = new Map();
  const walls = new Set();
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
      const shell = new Float32Array(unpack(building.shell).buffer);
      check(shell.length && shell.length % 9 === 0 && shell.every(Number.isFinite));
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
        walls.add(part.wall);
        return { ...part, position, color };
      });
      owners.set(building.id, { shell, parts });
    }
    tiles.set(tile.id, owners);
  }
  check(walls.size);
  return { tiles, count: walls.size, bytes: pin.bytes };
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

export async function streetIndex(url, pin, catalog) {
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
      index.schemaVersion === 1 &&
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
        row.walls > 0
    );
    descriptors.set(row.id, row);
  }
  return descriptors;
}

export async function streetTile(url, task, signal) {
  const pin = task.asset;
  const timeout = AbortSignal.timeout(5000);
  const bytes = await readBytes(
    new URL('streets/' + pin.sha256 + '.json.gz', url),
    pin,
    AbortSignal.any([timeout, signal])
  );
  const entry = await verify(bytes, pin);
  const result = decodeTiles([entry], pin, { tiles: [task.tile] });
  check(result.count === pin.walls && entry.buildings.length === pin.buildings);
  return result.tiles.get(task.tile.id);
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
  for (const part of detail.parts) {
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
    mesh.name = part.wall + '/' + part.material;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
