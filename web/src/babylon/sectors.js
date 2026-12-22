import { decodeCityBuffer } from '../data.js';

const base = './babylon/sectors/';
async function binary(name) {
  const r = await fetch(base + name);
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

function distance([west, south, east, north], center) {
  const x = center.x - 116,
    y = 188 - center.z;
  return Math.hypot(Math.max(0, west - x, x - east), Math.max(0, south - y, y - north));
}

// Only request nearby cells. Recheck the current view after the download
// so a late reply after a teleport cannot resurrect an evicted neighbourhood.
export function sectorCache(index, attach, detach, fetchBuffer = binary) {
  const cells = index.map((tile) => ({ tile, dist: Infinity }));
  let radius = 0,
    downloads = 0,
    released = 0,
    errors = 0;
  function select(center, range) {
    radius = range;
    for (const cell of cells) {
      const { tile } = cell;
      cell.dist = distance(tile.bounds, center);
      if (cell.handle && cell.dist > range + 65) {
        detach(cell.handle);
        cell.handle = null;
        released++;
      }
      if (cell.dist > range + 36 || cell.handle || cell.pending || cell.retry > Date.now()) continue;
      cell.pending = fetchBuffer(tile.file)
        .then((data) => {
          if (cell.dist > radius + 65) return;
          cell.handle = attach(geometry(tile, data));
          downloads++;
        })
        .catch((error) => {
          errors++;
          cell.retry = Date.now() + 3000;
          console.warn('[Buceo]', tile.file, error);
        })
        .finally(() => {
          cell.pending = null;
        });
    }
  }
  async function ready() {
    await Promise.all(cells.filter((c) => c.dist <= radius + 36).map((c) => c.pending));
    if (cells.some((c) => c.dist <= radius && !c.handle)) throw Error('Faltan sectores visibles de Buceo');
  }
  return {
    select,
    ready,
    stats: () => ({
      sectors: index.length,
      downloads,
      released,
      errors,
      loaded: cells.filter((c) => c.handle).length,
      pending: cells.filter((c) => c.pending).length,
    }),
  };
}
