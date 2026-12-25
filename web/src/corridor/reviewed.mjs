import * as Geo from '../geometry/index.js';

function check(ok) {
  if (!ok) throw Error('Invalid reviewed corridor facades');
}

function unpack(value) {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}

export async function decodeReviewed(bytes, pin, catalog) {
  check(bytes.byteLength === pin.bytes && pin.bytes <= 2 * 1024 ** 2);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  check(Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('') === pin.sha256);
  const data = JSON.parse(new TextDecoder().decode(bytes));
  check(
    data.kind === 'regional-playable-facades' &&
      data.schemaVersion === 1 &&
      data.visualOnly === true &&
      data.catalog === catalog.revision
  );
  const tiles = new Map();
  const walls = new Set();
  for (const entry of data.tiles) {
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

export async function loadReviewed(url, pin, catalog) {
  try {
    const response = await fetch(new URL('reviewed.json.gz?v=' + pin.sha256, url), {
      signal: AbortSignal.timeout(5000),
    });
    check(response.ok);
    const body = /gzip/i.test(response.headers.get('Content-Encoding') || '')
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
