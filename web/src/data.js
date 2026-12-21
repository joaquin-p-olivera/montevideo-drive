// Loading and decoding of the exported Buceo assets, plus terrain sampling helpers.

export async function fetchWithProgress(url, onProgress) {
  // Content-Length may be the compressed size (e.g. GitHub Pages gzip), so it is only used for progress
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (total) onProgress?.(Math.min(received / total, 0.99));
  }
  const out = new Uint8Array(received);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  console.info('[data] fetched', url, received, 'bytes');
  return out;
}

function decodeArray(buffer, meta) {
  const { offset, count, type, itemSize } = meta;
  if (type === 'u16q') {
    const q = new Uint16Array(buffer, offset, count);
    const out = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const c = i % itemSize;
      out[i] = meta.min[c] + (q[i] / 65535) * meta.span[c];
    }
    return out;
  }
  const ctor = { uint32: Uint32Array, uint16: Uint16Array, uint8: Uint8Array, float32: Float32Array }[type];
  return new ctor(buffer, offset, count);
}

import { unpackSky } from './baked-sky.js';

async function readHorizon(url) {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null; // Older exports and browsers retain runtime lighting.
  }
}

export async function loadCity(base, onProgress, buildId = 'dev') {
  const horizon =
    new URLSearchParams(globalThis.location?.search).get('bakedAO') === '0'
      ? null
      : readHorizon(`${base}/sky-access.bin?v=${buildId}`);
  const manifest = await (await fetch(`${base}/city.json?v=${buildId}`)).json();
  // geometry ships as base64 text (the host only serves text/image/media types)
  const b64 = new TextDecoder().decode(
    await fetchWithProgress(`${base}/city.b64.txt?v=${buildId}`, onProgress)
  );
  console.info('[app] build', buildId);
  const city = decodeCity(manifest, b64);
  const bytes = await horizon;
  if (bytes) city.bakedSky = unpackSky(city, bytes);
  if (city.bakedSky) console.info('[world] using baked horizon');
  return city;
}

export function decodeCity(manifest, b64) {
  const bin = atob(b64);
  const buffer = new ArrayBuffer(bin.length);
  const view = new Uint8Array(buffer);
  for (let i = 0; i < bin.length; i++) view[i] = bin.charCodeAt(i);
  return decodeCityBuffer(manifest, buffer);
}

export function decodeCityBuffer(manifest, buffer) {
  const arrays = {};
  for (const [name, meta] of Object.entries(manifest.arrays)) arrays[name] = decodeArray(buffer, meta);
  console.info('[data] city arrays', Object.keys(arrays).length, 'buildings', manifest.buildings.length);
  return { ...manifest, arrays };
}

// Terrain grid: cell centers at x = -W/2 + (i + 0.5) * cell, y = H/2 - (j + 0.5) * cell.
export class Ground {
  constructor(city) {
    const { nx, ny, cell, sink } = city.grid;
    Object.assign(this, { nx, ny, cell, sink });
    this.w = city.size[0];
    this.h = city.size[1];
    this.height = city.arrays.height;
    this.flags = city.arrays.flags;
    this.roofTop = city.arrays.roof_top;
  }

  index(x, y) {
    const i = Math.floor((x + this.w / 2) / this.cell);
    const j = Math.floor((this.h / 2 - y) / this.cell);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.ny) return -1;
    return j * this.nx + i;
  }

  inside(x, y) {
    return Math.abs(x) < this.w / 2 && Math.abs(y) < this.h / 2;
  }

  // Bilinear true ground height (not sunk), clamped to the grid border.
  heightAt(x, y) {
    const fi = Math.min(Math.max((x + this.w / 2) / this.cell - 0.5, 0), this.nx - 1.001);
    const fj = Math.min(Math.max((this.h / 2 - y) / this.cell - 0.5, 0), this.ny - 1.001);
    const i = Math.floor(fi),
      j = Math.floor(fj),
      tx = fi - i,
      ty = fj - j;
    const H = this.height,
      n = this.nx;
    const a = H[j * n + i],
      b = H[j * n + i + 1],
      c = H[(j + 1) * n + i],
      d = H[(j + 1) * n + i + 1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }

  roofAt(x, y) {
    const k = this.index(x, y);
    return k < 0 ? 0 : this.roofTop[k];
  }

  pavedAt(x, y) {
    const k = this.index(x, y);
    return k >= 0 && (this.flags[k] & 4) !== 0;
  }
}
