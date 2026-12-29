import { publishCorridor } from './rivera-corridor.mjs';
import { approachPaint } from '../../src/babylon/pereyra-paint.js';
import * as Geo from '../../src/geometry/index.js';
import { wallField } from './wall-field.mjs';
import { bakeBackdrop } from './backdrop.mjs';
// Publish metric, rendering-engine independent buffers. The driving grid,
// including roof_top (collisions), always travels with the common data.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { unpackSky, bakedSky } from '../../src/baked-sky.js';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { decodeCity, Ground } from '../../src/data.js';

const write = async (root, stem, bytes) => {
  const data = gzipSync(bytes);
  const id = createHash('sha256').update(data).digest('hex').slice(0, 16);
  const file = stem + '-' + id + '.bin';
  await writeFile(new URL(file, root), data);
  return file;
};

export function partition(arrays) {
  const sectors = new Map(),
    retained = { positions: [], buildings: [], indices: [] };
  for (const kind of ['roof', 'mark']) {
    const g = new Geo.Streams();
    const coords = arrays[kind + '_pos'];
    g.setAttribute('position', new Geo.Attribute(coords, 3));
    const indices = arrays[kind + '_idx'] ?? Uint32Array.from({ length: coords.length / 3 }, (_, i) => i);
    g.setIndex(new Geo.Attribute(indices, 1));
    // Compute shared normals before splitting across cells.
    g.computeVertexNormals();
    const normals = g.attributes.normal.array;
    for (let i = 0; i < indices.length; i += 3) {
      const tri = indices.subarray(i, i + 3);
      // More Buceo has a surveyed cut applied at runtime to just this roof.
      if (kind === 'roof' && tri.some((v) => arrays.roof_bld[v] === 864)) {
        for (const v of tri) {
          retained.indices.push(retained.buildings.length);
          retained.buildings.push(arrays.roof_bld[v]);
          retained.positions.push(...coords.subarray(v * 3, v * 3 + 3));
        }
        continue;
      }
      const x = coords[tri[0] * 3],
        y = coords[tri[0] * 3 + 1];
      const id = Math.floor(x / 128) + '_' + Math.floor(y / 128);
      if (!sectors.has(id))
        sectors.set(id, { id, bounds: [Infinity, Infinity, -Infinity, -Infinity], roof: [], mark: [] });
      const tile = sectors.get(id),
        b = tile.bounds;
      for (const v of tri) {
        const x = coords[v * 3],
          y = coords[v * 3 + 1],
          z = coords[v * 3 + 2];
        b[0] = Math.min(x, b[0]);
        b[1] = Math.min(y, b[1]);
        b[2] = Math.max(x, b[2]);
        b[3] = Math.max(y, b[3]);
        tile[kind].push(
          x,
          y,
          z,
          normals[3 * v],
          normals[3 * v + 1],
          normals[3 * v + 2],
          kind === 'mark' ? arrays.mark_col[v] : 0
        );
      }
    }
  }
  return { sectors, retained };
}

export async function publish() {
  const assets = new URL('../../public/assets/', import.meta.url);
  const out = new URL('../../public/babylon/sectors/', import.meta.url);
  await mkdir(out, { recursive: true });
  const manifest = JSON.parse(await readFile(new URL('city.json', assets)));
  const raw = await readFile(new URL('city.b64.txt', assets), 'utf8');
  const city = decodeCity(manifest, raw);
  const { arrays } = city;
  const { sectors, retained } = partition(approachPaint(arrays));
  const bytes = Buffer.from(raw, 'base64');
  const common = [],
    meta = {};
  let length = 0;
  function append(name, buffer, attr) {
    const pad = (4 - (length % 4)) % 4;
    common.push(Buffer.alloc(pad), buffer);
    meta[name] = { ...attr, offset: length + pad };
    length += buffer.length + pad;
  }
  for (const [name, a] of Object.entries(manifest.arrays)) {
    if (['roof_pos', 'roof_bld', 'roof_idx', 'mark_pos', 'mark_col'].includes(name)) continue;
    const width = { uint8: 1, uint16: 2, uint32: 4, u16q: 2, float32: 4 }[a.type];
    if (!width) throw Error(a.type);
    append(name, bytes.subarray(a.offset, a.offset + a.count * width), a);
  }
  for (const [name, values, type, ctor] of [
    ['roof_pos', retained.positions, 'float32', Float32Array],
    ['roof_idx', retained.indices, 'uint32', Uint32Array],
    ['roof_bld', retained.buildings, 'uint16', Uint16Array],
  ])
    append(name, Buffer.from(ctor.from(values).buffer), { count: values.length, type });
  const core = await write(out, 'common', Buffer.concat(common));
  const tiles = [];
  for (const { id, bounds, roof, mark } of sectors.values()) {
    const data = new Float32Array(roof.length + mark.length);
    data.set(roof);
    data.set(mark, roof.length);
    const file = await write(out, id, Buffer.from(data.buffer));
    tiles.push({ file, bounds, roof: roof.length / 7, mark: mark.length / 7 });
  }
  const index = { ...manifest, arrays: meta, core, tiles };
  index.riveraPatch = publishCorridor(out, city, raw, core);
  index.reflectance = await write(out, 'reflectance', wallField(city, new Ground(city)));
  index.backdrop = await write(out, 'backdrop', Buffer.from(bakeBackdrop(city).buffer));
  // Validate against the complete export before the sector split changes the roof hash.
  city.bakedSky = unpackSky(city, gunzipSync(await readFile(new URL('sky-access.bin', assets))));
  if (city.bakedSky) index.horizon = await write(out, 'horizon', bakedSky(city, true).image.data);
  await writeFile(new URL('index.json', out), JSON.stringify(index));
  console.log('Published', tiles.length, 'Buceo sectors');
}
