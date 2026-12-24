import { matchedElevations } from '../solano.js';
import { triangles } from './surface-data.js';

// Keep the lettering tied to its surveyed chord. Parcel IDs alone are
// insufficient after a new building export.
export function verdiBand(city, add) {
  const row = matchedElevations(city).rows.find(([id, s, t]) => id === 977 && s === 7.5 && t === -9.11);
  if (!row) return 0;
  const xyz = [];
  for (const [s, h] of [
    [row[1] + 0.25, 2.99],
    [row[3] - 0.25, 2.99],
    [row[3] - 0.25, 3.59],
    [row[1] + 0.25, 3.59],
  ]) {
    const t = row[2] + 1.155;
    xyz.push(
      -33.72234 - 0.59271852 * s + 0.80540968 * t,
      city.buildings[977][0] + h,
      -(116.12997 + 0.80540968 * s + 0.59271852 * t)
    );
  }
  const g = triangles(xyz, [0, 1, 2, 0, 2, 3], null, [0, 0, 1, 0, 1, 1, 0, 1]);
  add('verdi-fascia', g, undefined, undefined, './textures/rivera/verdi-band.jpg');
  return 1;
}

// Place the grayscale photo in the unused B channel of the runoff map.
// Mirror the ends for continuity and retain the existing sampler budget.
export function stoneField(wash, photo) {
  const out = new Uint8Array(256 * 256 * 4);
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      const i = y * 256 + x;
      out[4 * i] = wash[2 * i];
      out[4 * i + 1] = wash[2 * i + 1];
      out[4 * i + 2] =
        photo[4 * (256 * Math.floor((Math.min(y, 255 - y) * 48) / 128) + Math.min(x, 255 - x) * 2)];
      out[4 * i + 3] = 255;
    }
  return out;
}

export async function stonePixels() {
  const image = new Image();
  image.src = './textures/rivera/verdi-stone.jpg';
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 48;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  return ctx.getImageData(0, 0, 256, 48).data;
}
