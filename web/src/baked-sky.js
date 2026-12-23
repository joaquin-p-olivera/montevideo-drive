import * as Geo from './geometry/index.js';
// Local horizon field. RGB stores obstruction at 0, 8 and 24 m above
// grade. The fourth byte on disk stores the surveyed tree canopy.

export function geometryKey(city) {
  // A stale file after a map update must never shade the wrong street.
  let hash = 2166136261;
  for (const key of ['roof_pos', 'roof_idx', 'height']) {
    const a = city.arrays[key];
    for (const x of new Uint8Array(a.buffer, a.byteOffset, a.byteLength))
      hash = Math.imul(hash ^ x, 16777619);
  }
  return hash >>> 0;
}

export function unpackSky(city, bytes) {
  if (bytes.length < 16) return null;
  const header = new DataView(bytes.buffer, bytes.byteOffset, 16);
  const width = header.getUint32(4, true),
    height = header.getUint32(8, true);
  if (
    header.getUint32(0, true) !== 0x314f414d ||
    width !== city.size[0] ||
    height !== city.size[1] ||
    bytes.length !== 16 + width * height * 4 ||
    header.getUint32(12, true) !== geometryKey(city)
  )
    return null;
  const count = width * height;
  const values = new Uint8Array(count * 4);
  for (let c = 0; c < 4; c++)
    for (let i = 0; i < count; i++) values[4 * i + c] = Math.round((bytes[16 + c * count + i] * 255) / 63);
  return { width, height, values };
}

const maps = new WeakMap();
export function bakedSky(city, liveCanopy = false) {
  const sky = city?.bakedSky;
  if (!sky) return null;
  let both = maps.get(sky);
  if (!both) maps.set(sky, (both = {}));
  if (both[liveCanopy]) return both[liveCanopy];
  const { width, height, values } = sky;
  const { cell, nx } = city.grid,
    ground = city.arrays.height;
  const texels = values.slice();
  for (let j = 0, k = 0; j < height; j++) {
    const row = Math.floor(j / cell) * nx;
    for (let i = 0; i < width; i++, k += 4) {
      // In Ultra streetIrradiance uses the actual pruned tree transforms.
      // Include the stored fallback only for tiers without that pass.
      if (!liveCanopy) texels[k] += Math.round(((255 - texels[k]) * 0.78 * values[k + 3]) / 255);
      texels[k + 3] = Geo.scalar.clamp(Math.round(4 * ground[row + Math.floor(i / cell)]), 0, 255);
    }
  }
  const t = new Geo.Raster(texels, width, height);
  t.minFilter = t.magFilter = Geo.smooth;
  t.needsUpdate = true;
  both[liveCanopy] = t;
  return t;
}
