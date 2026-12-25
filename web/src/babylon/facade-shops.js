import { retailRoom } from './retail-room.js';
import { paint } from './surface-data.js';
import { displayBays } from '../rivera-lab/display.js';
import { cellUV } from './facade-atlas.js';

// Identify the surveyed openings themselves. Shop locations stay tied to
// solano.js even if a later export changes their order or building IDs.
export function shopType({ position: [x, , z], width, height, tint, display }) {
  const s = -(x + 33.72234) * 0.59271852 + (-z - 116.12997) * 0.80540968;
  const t = (x + 33.72234) * 0.80540968 + (-z - 116.12997) * 0.59271852;
  if (Math.abs(s - 94) < 0.2) {
    if (Math.abs(t + 27.2) < 0.18 && tint === 0xfff6ea) return 'grido';
    if (Math.abs(t + 23.95) < 0.18 && tint === 0xfff4e2) return 'express';
  }
  if (s > 122 && s < 145 && t < -10 && t > -35 && tint === 0xf6f8ff && Math.abs(height - 2.9) < 0.02)
    return 'pharmacy';
  if (!display && tint === 0xfff4e2 && width < 1.5 && s > 84 && s < 95 && t > -23 && t < -10) return 'frost';
  return null;
}

// Local survey coordinates of the middle Rivera display. A moved or
// reshaped opening falls back to the illustrated atlas.
export function photoBay({ position: [x, , z], width, height }) {
  return (
    Math.hypot(x + 102.19, z + 182.55) < 0.12 &&
    Math.abs(width - 2.63) < 0.05 &&
    Math.abs(height - 2.3) < 0.05
  );
}
// The smaller Rivera window directly under the projecting corner sign.
export function cornerBay({ position: [x, , z], width, height }) {
  return (
    Math.hypot(x + 99.714, z + 184.375) < 0.12 &&
    Math.abs(width - 2.18) < 0.05 &&
    Math.abs(height - 2.3) < 0.05
  );
}
const rubber = paint(0x1f2021);
const alloy = paint(0xa9abad);
const white = paint(0xffffff);

export function shopRecesses(face, details, volume = false, deepFronts = false) {
  const openings = details.find((m) => m.userData.shopOpenings)?.userData.shopOpenings;
  if (!openings) return 0;
  const displays = displayBays(openings);
  let count = 0,
    grocery = 0;
  for (const [i, o] of openings.entries()) {
    const type = displays[i] ? 'grocery' : shopType(o);
    if (!type) continue;
    const {
      position: [x, z, minusY],
      angle,
      width,
      height,
    } = o;
    const dx = Math.cos(angle),
      dy = Math.sin(angle);
    const w = width - 0.02,
      h = height - 0.02;
    const point = (u, v, d, uv = [u, v]) => [
      x + dx * (u - w / 2) + dy * d,
      -minusY + dy * (u - w / 2) - dx * d,
      z + v - h / 2,
      ...uv,
    ];
    function rect(kind, color, l, r, b, t, d, cell) {
      const at = (a, v) =>
        point(l + (r - l) * a, b + (t - b) * v, d, cell === undefined ? [a, v] : cellUV(cell, a, v));
      face(kind, color, at(0, 0), at(1, 0), at(1, 1), at(0, 1));
    }
    if (volume && w > 0.65 && h > 1.6 && type !== 'frost') {
      // Recess the glazing between folded steel returns. Entrances stay
      // flush at the foot. Only fixed display windows receive a sill.
      const display = type === 'grocery';
      for (const x of [0.039, w - 0.039]) {
        const edge = x < w / 2 ? x - 0.038 : x + 0.038;
        const profile = [
          [edge, 0.078],
          [edge, 0.207],
          [x, 0.207],
          [x, 0.142],
          [x - 0.016 * Math.sign(x - edge), 0.142],
        ];
        for (let j = 1; j < profile.length; j++) {
          const [a, d] = profile[j - 1],
            [b, f] = profile[j];
          face(
            'trim',
            j === 2 ? alloy : rubber,
            point(a, 0, d),
            point(a, h, d),
            point(b, h, f),
            point(b, 0, f)
          );
        }
      }
      const header = h - 0.134;
      rect('trim', rubber, 0.04, w - 0.04, header, h, 0.201);
      rect('flashing', alloy, 0.04, w - 0.04, header + 0.019, header + 0.042, 0.205);
      face(
        'trim',
        rubber,
        point(0.04, header, 0.069),
        point(0.04, header, 0.201),
        point(w - 0.04, header, 0.201),
        point(w - 0.04, header, 0.069)
      );
      if (display) {
        face(
          'trim',
          alloy,
          point(0, 0.092, 0.067),
          point(w, 0.092, 0.067),
          point(w, 0.063, 0.261),
          point(0, 0.063, 0.261)
        );
        rect('trim', rubber, 0, w, 0, 0.063, 0.261);
      }
    }
    // Draw the backdrop just ahead of the original room proxy but behind
    // the measured signs, shelf rails, mullions and transparent outer pane.
    const parts = type === 'pharmacy' ? Math.max(2, Math.round((w + 0.14) / 1.4)) : 1;
    for (let k = 0; k < parts; k++) {
      let cell;
      if (type === 'grocery') cell = photoBay(o) ? 2 : volume ? (cornerBay(o) ? 0 : 1) : grocery++ % 2;
      if (type === 'grido') cell = 4;
      if (type === 'express') cell = 3;
      if (type === 'frost') cell = 5;
      if (type === 'pharmacy') cell = k % 4 === 0 ? 7 : k % 4 === 1 ? 3 : 6;
      if (o.recessed) {
        retailRoom(face, point, rect, type, cell, w, h, i, volume, deepFronts);
        continue;
      }
      rect('shop-recess', white, (w * k) / parts, (w * (k + 1)) / parts, 0, h, 0.008, cell);
    }
    // Expose the frame depth between the shelf card and the outer glass,
    // particularly at oblique angles along Rivera. Keep the aperture clear.
    for (const edge of [0, w])
      face(
        'trim',
        rubber,
        point(edge, 0, 0.008),
        point(edge, h, 0.008),
        point(edge, h, 0.07),
        point(edge, 0, 0.07)
      );
    face('trim', alloy, point(0, 0, 0.008), point(w, 0, 0.008), point(w, 0, 0.07), point(0, 0, 0.07));
    face('trim', rubber, point(0, h, 0.008), point(0, h, 0.07), point(w, h, 0.07), point(w, h, 0.008));
    if (type === 'pharmacy' || type === 'express' || type === 'grido') {
      const leaves = type === 'pharmacy' ? parts : type === 'express' ? 2 : 3;
      for (let j = 1; j < leaves; j++) {
        const u = (j * w) / leaves;
        rect('trim', rubber, u - 0.024, u + 0.024, 0, h, 0.071);
        rect('trim', alloy, u - 0.024, u - 0.018, 0, h, 0.073);
      }
      const y = type === 'pharmacy' ? h * 0.78 : h - 0.22;
      rect('trim', rubber, 0, w, y, y + 0.043, 0.072);
      rect('trim', alloy, 0, w, 0.025, 0.06, 0.074);
      // Recessed lower track and its two end returns stay within the
      // surveyed width, including the narrow corner door.
      rect('trim', rubber, 0, w, 0, 0.025, 0.07);
      for (const u of [0, w - 0.022]) rect('trim', alloy, u, u + 0.022, 0.06, y, 0.074);
    }
    count++;
  }
  return count;
}
