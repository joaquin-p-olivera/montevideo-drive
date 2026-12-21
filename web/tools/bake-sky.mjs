// Offline, deterministic one-metre horizon raster from the exported roof
// triangles. Rows run north to south, as in Ground. Run from web/.
import { readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { decodeCity } from '../src/data.js';
import { geometryKey } from '../src/baked-sky.js';
import { pruneTrees, treeShape } from '../src/props.js';

export function roofGrid(city) {
  const [w, h] = city.size,
    z = new Float32Array(w * h);
  const { roof_pos: p, roof_idx: indices } = city.arrays;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3,
      b = indices[i + 1] * 3,
      c = indices[i + 2] * 3;
    const x = p[a] + w / 2 - 0.5,
      y = h / 2 - p[a + 1] - 0.5;
    const bx = p[b] - p[a],
      by = p[a + 1] - p[b + 1],
      cx = p[c] - p[a],
      cy = p[a + 1] - p[c + 1];
    const det = bx * cy - by * cx;
    if (Math.abs(det) < 1e-6) continue;
    const u0 = Math.max(0, Math.ceil(x + Math.min(0, bx, cx))),
      u1 = Math.min(w - 1, x + Math.max(0, bx, cx));
    const v0 = Math.max(0, Math.ceil(y + Math.min(0, by, cy))),
      v1 = Math.min(h - 1, y + Math.max(0, by, cy));
    for (let v = v0; v <= v1; v++)
      for (let u = u0; u <= u1; u++) {
        const l = ((u - x) * cy - (v - y) * cx) / det,
          r = ((v - y) * bx - (u - x) * by) / det;
        if (l < 0 || r < 0 || l + r > 1) continue;
        z[v * w + u] = Math.max(z[v * w + u], (1 - l - r) * p[a + 2] + l * p[b + 2] + r * p[c + 2]);
      }
  }
  return z;
}

export function horizon(w, h, roofs, ground, grid) {
  const result = new Uint8Array(w * h * 4);
  const rays = Array.from({ length: 16 }, (_, i) => {
    const angle = (i * Math.PI) / 8;
    return [1, 2, 3, 4, 5, 7, 9, 12, 16, 21, 27, 34].map((d) => {
      const x = Math.round(d * Math.cos(angle)),
        y = Math.round(d * Math.sin(angle));
      return { x, y, inv: 1 / (x * x + y * y), offset: y * w + x };
    });
  });
  // Integrate sin²(elevation) over azimuth. Keep three heights to avoid
  // projecting street-level occlusion up to the tops of towers.
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const level = ground[Math.floor(y / grid.cell) * grid.nx + Math.floor(x / grid.cell)];
      let low = 0,
        mid = 0,
        high = 0;
      for (const ray of rays) {
        let a = 0,
          b = 0,
          c = 0;
        for (const d of ray) {
          if (x + d.x < 0 || x + d.x >= w || y + d.y < 0 || y + d.y >= h) break;
          const rise = roofs[i + d.offset] - level;
          if (rise <= 0 || !roofs[i + d.offset]) continue;
          a = Math.max(a, rise * rise * d.inv);
          if (rise > 8) b = Math.max(b, (rise - 8) ** 2 * d.inv);
          if (rise > 24) c = Math.max(c, (rise - 24) ** 2 * d.inv);
        }
        low += a / (1 + a);
        mid += b / (1 + b);
        high += c / (1 + c);
      }
      result[i * 4] = Math.round(low * 15.9375);
      result[i * 4 + 1] = Math.round(mid * 15.9375);
      result[i * 4 + 2] = Math.round(high * 15.9375);
    }
  return result;
}

export function canopy(field, w, h, trees) {
  for (const [x, y, , height, r, kind] of pruneTrees(trees)) {
    if (treeShape(kind) === 'bare') continue;
    const cx = x + w / 2 - 0.5,
      cy = h / 2 - y - 0.5,
      spread = r * 1.45 + Math.min(height * 0.32, 4);
    const density = Math.min(0.85, (2.6 * r * r) / (r * r + (0.7 * height) ** 2));
    for (let j = Math.max(0, Math.ceil(cy - spread)); j <= Math.min(h - 1, cy + spread); j++)
      for (let i = Math.max(0, Math.ceil(cx - spread)); i <= Math.min(w - 1, cx + spread); i++) {
        const k = 4 * (j * w + i) + 3;
        const t = Math.max(0, 1 - ((i - cx) ** 2 + (j - cy) ** 2) / (spread * spread));
        field[k] += Math.round((255 - field[k]) * density * t * t);
      }
  }
}

async function main() {
  const read = (name) => readFile(new URL('../public/assets/' + name, import.meta.url), 'utf8');
  const city = decodeCity(JSON.parse(await read('city.json')), await read('city.b64.txt'));
  const [w, h] = city.size,
    roofs = roofGrid(city);
  const values = horizon(w, h, roofs, city.arrays.height, city.grid);
  canopy(values, w, h, JSON.parse(await read('props.json')).trees);
  // Planar channels and 6-bit steps preserve smooth transitions after
  // bilinear filtering while keeping most of the payload compressible.
  const planes = Buffer.alloc(values.length);
  for (let i = 0; i < values.length; i++)
    planes[(i & 3) * w * h + (i >> 2)] = Math.round((values[i] * 63) / 255);
  const header = Buffer.alloc(16);
  [0x314f414d, w, h, geometryKey(city)].forEach((v, i) => header.writeUInt32LE(v, 4 * i));
  const packed = gzipSync(Buffer.concat([header, planes]), { level: 9 });
  await writeFile(new URL('../public/assets/sky-access.bin', import.meta.url), packed);
  console.log(
    'Baked horizon',
    w,
    h,
    'roof cells',
    roofs.filter((z) => z > 0).length,
    'gzip bytes',
    packed.length
  );
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
