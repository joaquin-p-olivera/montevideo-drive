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

// The opposite view looks up Verdi towards Solano. Fit the café return
// to the measured chord, stopping before the separate service door.
export function verdiReturns(city, ground, add, fittedReturn = false) {
  const { rows } = matchedElevations(city);
  const base = city.buildings[977]?.[0];
  let count = 0;
  function panel(kind, points, map, tint) {
    const g = triangles(
      points.flatMap(([x, y, z]) => [x, z, -y]),
      [0, 1, 2, 0, 2, 3],
      null,
      [0, 0, 1, 0, 1, 1, 0, 1]
    );
    add(kind, g, undefined, tint, map);
  }
  if (rows.some(([id]) => id === 977)) {
    const point = (u, z, d) => [-46.01 - 0.845 * u + 0.536 * d, 115.13 - 0.536 * u - 0.845 * d, base + z];
    for (const u of [1.54, 4.04]) {
      const [x, y] = point(u, 0, 0);
      if (city.accessMask?.(x, y, -0.845, -0.536, 2.31, base, base + 3.8)) continue;
      const face = (kind, l, r, b, t, d, map, tint) =>
        panel(kind, [point(r, b, d), point(l, b, d), point(l, t, d), point(r, t, d)], map, tint);
      const frame = { r: 0.41, g: 0.39, b: 0.35 };
      face('verdi-glass', u - 1.05, u + 1.05, 0.91, 3.05, 0.053, './textures/rivera/verdi-window.jpg');
      for (const edge of [u - 1.05, u, u + 1.05])
        face('trim', edge - 0.035, edge + 0.035, 0.86, 3.1, 0.094, null, frame);
      face('trim', u - 1.13, u + 1.13, 0.82, 0.95, 0.128, null, frame);
      face('trim', u - 1.18, u + 1.18, 3.04, 3.15, 0.125, null, frame);
      panel(
        'trim',
        [
          point(u + 1.18, 3.15, 0.125),
          point(u - 1.18, 3.15, 0.125),
          point(u - 1.18, 3.15, 0),
          point(u + 1.18, 3.15, 0),
        ],
        null,
        frame
      );
      count++;
    }
  }
  if (rows.some(([id]) => id === 1208)) {
    // Painted blade in the forecourt, clear of the walking strip.
    // The fitted return straightens the stepped shell across the old blade.
    // Advance along its normal only when that return is actually present.
    const offset = fittedReturn ? 1.28 : 0;
    const x = -50.58 - 0.536 * offset,
      y = 95.49 + 0.845 * offset,
      h = ground.heightAt(x, y);
    const point = (u, z, d) => [x - 0.536 * u + 0.845 * d, y + 0.845 * u + 0.536 * d, h + z];
    for (const side of [-1, 1]) {
      const a = 0.46 * side,
        d = 0.075 * side;
      panel(
        'verdi-blade',
        [point(-a, 0.19, d), point(a, 0.19, d), point(a, 3.13, d), point(-a, 3.13, d)],
        './textures/rivera/verdi-sign.jpg'
      );
      panel('trim', [point(a, 0, -d), point(a, 0, d), point(a, 3.13, d), point(a, 3.13, -d)], null, {
        r: 0.045,
        g: 0.04,
        b: 0.035,
      });
    }
    count++;
  }
  return count;
}
