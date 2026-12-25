import { sash } from './edge-volume.js';
// Survey coordinates are east, north, height. Fit a continuous elevation
// outside short stair-stepped LiDAR edges, without changing the road mesh
// or opening holes in the collision shell. The street is left of A -> B.
import { paint } from './surface-data.js';
import { cellUV } from './facade-atlas.js';

const cream = paint(0xd3ccb7),
  metal = paint(0x343436),
  sill = paint(0x968e80);
const shadow = paint(0x504c46),
  brick = paint(0xa56850),
  mortar = paint(0xd1c6af);
const pane = paint(0xc1cbd2);

function elevation(city, ground, face, id, A, B, stats) {
  const volume = stats.fittedWindows !== undefined;
  const width = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const dx = (B[0] - A[0]) / width,
    dy = (B[1] - A[1]) / width;
  const base = city.buildings[id][0];
  const at = (s, z, d = 0) => [A[0] + s * dx - d * dy, A[1] + s * dy + d * dx, base + z, s / 2, z / 2];
  const grade = (s) => {
    const [x, y] = at(s, 0);
    return ground.heightAt(x, y) - base;
  };
  function blocked(s, t, b, h) {
    // Access records refer to the stepped shell, up to a metre behind the
    // fitted face. Query parallel strips all the way back to that shell.
    for (const offset of [0, -0.45, -0.9, -1.35]) {
      const [x, y] = at((s + t) / 2, 0, offset);
      if (city.accessMask?.(x, y, dx, dy, t - s, base + b, base + h)) return true;
    }
    return false;
  }
  function panel(color, s, t, b, h, d, kind = 'trim') {
    face(kind, color, at(s, b, d), at(s, h, d), at(t, h, d), at(t, b, d));
  }
  // Give each return, projecting ledge and rail a lit top and darker
  // soffit. Emit the back only for exposed elements such as railings.
  function box(color, s, t, b, h, back, d, open = false) {
    panel(color, s, t, b, h, d);
    face('trim', color, at(s, h, back), at(t, h, back), at(t, h, d), at(s, h, d));
    face('trim', shadow, at(s, b, d), at(t, b, d), at(t, b, back), at(s, b, back));
    face('trim', color, at(s, b, back), at(s, h, back), at(s, h, d), at(s, b, d));
    face('trim', color, at(t, b, d), at(t, h, d), at(t, h, back), at(t, b, back));
    if (open) face('trim', color, at(t, b, back), at(t, h, back), at(s, h, back), at(s, b, back));
  }
  function window(s, t, b, h, cell, blind = false) {
    const p = (u, v) => {
      const xyz = at(s + u * (t - s), b + v * (h - b), 0.037);
      return [...xyz.slice(0, 3), ...cellUV(cell, u, v)];
    };
    // Vary transmission by room. Keep deeper gallery doors in cool shade.
    const glass = !volume
      ? pane
      : h - b > 2.1
        ? paint(0x808f98)
        : paint([0xbac4ce, 0x97a8b4, 0xcdc6b6, 0x909fa8][cell % 4]);
    face('residential-pane', glass, p(0, 0), p(0, 1), p(1, 1), p(1, 0));
    for (const x of [s, t]) box(sill, x - 0.052, x + 0.052, b, h, 0, 0.19);
    for (const x of [s, (s + t) * 0.5, t]) panel(metal, x - 0.029, x + 0.029, b, h, 0.072);
    box(cream, s - 0.11, t + 0.11, b - 0.087, b + 0.02, -0.03, 0.27);
    box(sill, s - 0.08, t + 0.08, h - 0.06, h + 0.08, -0.025, 0.235);
    if (volume) {
      sash(face, at, s + 0.022, t - 0.022, b + 0.02, h - 0.06, 0.037);
      box(metal, s + 0.055, t - 0.055, h - 0.114, h - 0.061, 0.04, 0.136);
      box(shadow, s - 0.06, t + 0.06, b - 0.115, b - 0.088, 0.148, 0.236);
      for (const x of [s + 0.055, t - 0.082]) box(metal, x, x + 0.027, b + 0.023, h - 0.065, 0.119, 0.159);
      if (blind) {
        // Overlapping sloped blades leave gaps for the recessed glazing.
        const count = 6 + (cell % 4) * 2;
        for (let i = 0; i < count; i++) {
          const y = h - 0.11 - i * 0.073;
          face(
            'trim',
            i % 2 ? cream : mortar,
            at(s + 0.085, y - 0.079, 0.157),
            at(s + 0.085, y, 0.129),
            at(t - 0.085, y, 0.129),
            at(t - 0.085, y - 0.079, 0.157)
          );
        }
        const bottom = h - 0.11 - count * 0.073;
        box(sill, s + 0.083, t - 0.083, bottom - 0.031, bottom, 0.13, 0.17);
      }
      // Shade the head recess and return the jamb on each side of the
      // pane. The narrow runoff strip stays below the sill projection.
      panel(shadow, s + 0.08, t - 0.08, h - 0.178, h - 0.117, 0.057);
      for (const x of [s + 0.056, t - 0.084]) box(sill, x, x + 0.028, b + 0.03, h - 0.08, 0.158, 0.197);
      stats.fittedWindows++;
    } else if (blind) {
      panel(cream, s + 0.05, t - 0.05, h - 0.62, h - 0.065, 0.118);
      for (let j = 1; j < 7; j++)
        panel(sill, s + 0.05, t - 0.05, h - 0.07 - 0.08 * j, h - 0.06 - 0.08 * j, 0.125);
    }
    stats.streetWindows++;
  }
  function gallery(s, t, z) {
    box(cream, s, t, z - 0.16, z, -0.09, 1.17);
    for (const x of [s, t - 0.1]) box(cream, x, x + 0.1, z, z + 2.95, 0.98, 1.12, true);
    for (const h of [0.16, 0.43, 0.68, 0.96]) box(cream, s, t, z + h, z + h + 0.044, 1.075, 1.13, true);
    for (let x = s + 0.72; x < t - 0.13; x += 0.74)
      box(metal, x, x + 0.024, z + 0.015, z + 0.99, 1.08, 1.11, true);
    for (const x of [s, t - 0.05]) box(cream, x, x + 0.05, z + 0.93, z + 1, 0.04, 1.14, true);
    if (volume) {
      // Carry each guard around the exposed slab end. Recess the drip
      // behind the slab nose, away from the sliding door track.
      box(shadow, s + 0.02, t - 0.02, z - 0.193, z - 0.161, 0.17, 1.07);
      box(sill, s + 0.01, t - 0.01, z + 0.006, z + 0.026, 0.287, 1.13);
      for (const x of [s + 0.027, t - 0.063]) {
        for (const y of [0.17, 0.43, 0.68]) box(metal, x, x + 0.036, z + y, z + y + 0.032, 0.19, 0.973, true);
        for (const d of [0.26, 0.62]) box(metal, x, x + 0.036, z + 0.027, z + 0.93, d, d + 0.028, true);
        box(sill, x - 0.019, x + 0.055, z + 2.72, z + 2.79, 0.17, 0.972, true);
      }
      for (let x = s + 0.24; x < t - 0.1; x += 0.37)
        box(metal, x, x + 0.019, z + 0.027, z + 0.96, 1.042, 1.072, true);
      // External channels carry the soffit and collect runoff down
      // the corner of each paired balcony, leaving the aperture open.
      for (const x of [s + 0.099, t - 0.173]) {
        box(sill, x, x + 0.074, z + 0.03, z + 2.788, 0.18, 0.276, true);
        box(cream, x + 0.008, x + 0.055, z + 0.031, z + 2.766, 0.275, 0.296);
        for (const level of [0.23, 2.51])
          box(metal, x - 0.012, x + 0.082, z + level, z + level + 0.047, 0.185, 0.307);
      }
      box(sill, s + 0.025, t - 0.025, z + 2.787, z + 2.91, 0.29, 1.088, true);
      for (let d = 0.36; d < 1.07; d += 0.18)
        box(shadow, s + 0.026, t - 0.026, z + 2.766, z + 2.784, d, d + 0.031);
      stats.galleryReturns += 2;
    }
    stats.streetBalconies++;
  }
  function bay(s, t, b, h, finish, color, left, right, low, high, cell, blind) {
    const wall = (a, c, z, top) => panel(color, a, c, z, top, 0.165, finish);
    wall(s, t, b, low);
    wall(s, t, high, h);
    wall(s, left, low, high);
    wall(right, t, low, high);
    window(left, right, low, high, cell, blind);
  }
  function guard(s, t, z) {
    box(metal, s, t, z + 0.49, z + 0.537, 0.372, 0.418, true);
    box(metal, s, t, z + 0.035, z + 0.068, 0.378, 0.407, true);
    for (const x of [s, t - 0.035]) box(metal, x, x + 0.035, z, z + 0.52, 0.17, 0.4, true);
    for (let x = s + 0.15; x < t - 0.08; x += 0.15) {
      if (volume) box(metal, x, x + 0.021, z + 0.06, z + 0.493, 0.38, 0.405, true);
      else panel(metal, x, x + 0.019, z + 0.05, z + 0.5, 0.395);
    }
  }
  // Recess the shop display visually between the glazing and deep
  // lintel. Keep all frames inside the existing reveal.
  function transom(s, t, b, h) {
    const rail = h - 0.55;
    box(metal, s, t, rail - 0.042, rail + 0.042, 0.038, 0.151);
    for (const f of [0.25, 0.75]) {
      const x = s + f * (t - s);
      box(metal, x - 0.024, x + 0.024, b, h, 0.04, 0.144);
    }
    box(sill, s, t, b + 0.09, b + 0.16, 0.04, 0.167);
  }
  function cap(h, back) {
    if (volume) {
      box(shadow, 0, width, h - 0.26, h - 0.144, back, 0.2);
      box(metal, 0, width, h + 0.073, h + 0.106, back, 0.348, true);
    }
    box(sill, 0, width, h - 0.14, h, back, 0.26);
    box(cream, 0, width, h, h + 0.072, back, 0.33);
  }
  return { guard, transom, width, grade, blocked, box, bay, cap, panel, gallery };
}

// Verify the export before using a local template. A renumbered building
// or a future authoritative panel must leave the existing mesh untouched.
function anchors(city, id, ends) {
  const a = city.arrays;
  let bits = 0;
  for (let i = 0; i < a.wall_bld.length; i++) {
    if (a.wall_bld[i] !== id) continue;
    if (city.panelCuts?.has(i - (i % 3))) return false;
    for (let j = 0; j < 2; j++) {
      if (Math.hypot(a.wall_pos[3 * i] - ends[j][0], a.wall_pos[3 * i + 1] - ends[j][1]) < 0.09)
        bits |= 1 << j;
    }
  }
  return bits === 3;
}

// Fit the two closed roof setbacks to the exported upper edges. A different
// survey or a replacement panel invalidates the fit. Keep the existing shell
// behind the brick finish, including the short step between the two planes.
function setback(city, face, start, end, lowerLeft, lowerRight) {
  const id = 1339;
  if (!anchors(city, id, [start, end])) return 0;
  const { wall_bld: ids, wall_pos: p } = city.arrays;
  const matches = (i, target) => Math.hypot(...target.map((v, k) => p[3 * i + k] - v)) < 0.018;
  let found = false;
  for (let i = 0; i < ids.length; i += 3) {
    if (
      ids[i] === id &&
      matches(i, start) &&
      matches(i + 1, end) &&
      matches(i + 2, [end[0], end[1], lowerRight])
    ) {
      found = true;
      break;
    }
  }
  if (!found) return 0;
  const dx = end[0] - start[0],
    dy = end[1] - start[1],
    length = Math.hypot(dx, dy);
  const top = (s) => start[2] + ((end[2] - start[2]) * s) / length;
  const bottom = (s) => lowerLeft + ((lowerRight - lowerLeft) * s) / length;
  function v(s, h, d) {
    return [start[0] + (dx * s - dy * d) / length, start[1] + (dy * s + dx * d) / length, h, s / 2, h / 2];
  }
  const count = Math.round(length / 3.1);
  for (let i = 0; i < count; i++) {
    const a = (i * length) / count,
      b = ((i + 1) * length) / count;
    const l = a + 0.055,
      r = b - 0.055;
    const panel = (kind, color, x, y, low, high, d) =>
      face(kind, color, v(x, low(x), d), v(x, high(x), d), v(y, high(y), d), v(y, low(y), d));
    const base = (x) => bottom(x) + 0.195,
      head = (x) => top(x) - 0.17;
    panel('brick', paint(i % 2 ? 0x955441 : 0x9b5b46), l, r, base, head, 0.028);
    panel('trim', shadow, a, b, bottom, base, 0.043);
    // Fold the roof membrane up to the wall, following the LiDAR slope.
    face(
      'trim',
      metal,
      v(a, bottom(a) + 0.11, 0.044),
      v(b, bottom(b) + 0.11, 0.044),
      v(b, bottom(b) + 0.033, 0.29),
      v(a, bottom(a) + 0.033, 0.29)
    );
    panel(
      'trim',
      sill,
      l,
      r,
      (x) => base(x) - 0.03,
      (x) => base(x) + 0.017,
      0.074
    );
    panel('trim', sill, a, b, head, top, 0.074);
    for (const x of [a, b - 0.055]) {
      const y = x + 0.055,
        inside = x === a ? y : x;
      panel('trim', sill, x, y, base, head, 0.083);
      face(
        'trim',
        shadow,
        v(inside, base(inside), 0.028),
        v(inside, head(inside), 0.028),
        v(inside, head(inside), 0.083),
        v(inside, base(inside), 0.083)
      );
    }
    face(
      'trim',
      cream,
      v(a, top(a) + 0.028, -0.126),
      v(b, top(b) + 0.028, -0.126),
      v(b, top(b) + 0.028, 0.099),
      v(a, top(a) + 0.028, 0.099)
    );
    panel(
      'trim',
      metal,
      a,
      b,
      (x) => top(x) - 0.026,
      (x) => top(x) + 0.028,
      0.099
    );
    face(
      'trim',
      shadow,
      v(l, head(l), 0.028),
      v(r, head(r), 0.028),
      v(r, head(r), 0.074),
      v(l, head(l), 0.074)
    );
  }
  return count;
}

export function streetElevations(city, ground, face, covered, volume = false) {
  const stats = { streetWindows: 0, streetBalconies: 0 };
  if (volume) Object.assign(stats, { fittedWindows: 0, galleryReturns: 0 });
  // The corner survey of Bocatti covers Solano only. Verdi climbs over
  // two metres here. Step each plinth and keep the shop entrance clear.
  if (
    covered.has(1208) &&
    anchors(city, 1208, [
      [-70.99, 82.51],
      [-48, 97],
    ])
  ) {
    stats.bocattiReturn = true;
    const e = elevation(city, ground, face, 1208, [-70.85, 82.95], [-46.5, 98.39], stats);
    const w = e.width / 8;
    for (let i = 0; i < 8; i++) {
      const s = i * w,
        t = s + w,
        h = i < 3 ? 8.55 : i < 6 ? 7.66 : 7.08;
      const b = Math.min(e.grade(s), e.grade(t)) - 0.36,
        floor = h - 3;
      const color = [mortar, paint(0xb6ab93), cream][i < 3 ? 0 : i < 6 ? 1 : 2];
      if (!e.blocked(s, t, b, floor)) {
        const start = Math.max(e.grade(s), e.grade(t)) + 0.3;
        e.bay(s, t, b, floor, 'plaster', color, s + 0.43, t - 0.43, start, floor - 0.38, i % 8, false);
        e.transom(s + 0.45, t - 0.45, start, floor - 0.38);
        if (volume) {
          // A boxed shutter track and short fascia under the stepped
          // lintel. End each folded shutter inside its own bay.
          const top = floor - 0.39;
          e.box(sill, s + 0.29, t - 0.29, top - 0.13, top + 0.074, 0.145, 0.35);
          const folds = [2, 6, 3, 4, 1, 5, 3, 2][i];
          for (let k = 0; k < folds; k++) {
            const y = top - 0.133 - 0.078 * k;
            if (y < start + 0.24) break;
            e.box(k % 2 ? mortar : sill, s + 0.5, t - 0.5, y - 0.073, y, 0.121, 0.19);
          }
          for (const x of [s + 0.42, t - 0.49]) e.box(metal, x, x + 0.07, start, top, 0.188, 0.235);
        }
        e.panel(shadow, s, t, b, start - 0.09, 0.18);
        e.box(metal, s, t, floor - 0.29, floor - 0.12, -0.25, 0.49);
      }
      e.bay(
        s,
        t,
        floor,
        h,
        'plaster',
        color,
        s + 0.86,
        t - 0.86,
        floor + 0.65,
        h - 0.63,
        (i + 3) % 8,
        i % 3 !== 1
      );
      if (i !== 3 && i !== 6) e.guard(s + 0.75, t - 0.75, floor + 0.67);
      // Close the sides where a doorway retains the original setback.
      for (const edge of [s, t - 0.085]) e.box(sill, edge, edge + 0.085, b, h - 0.18, -1.18, 0.177);
      e.box(cream, s, t, h - 0.18, h, -1.14, 0.34);
      if (i === 0 || i === 3 || i === 6) e.box(sill, s, s + 0.16, floor, h, -0.95, 0.23);
    }
  }
  // The two flat Verdi returns are beyond the historical café windows.
  if (
    covered.has(977) &&
    anchors(city, 977, [
      [-52.5, 111.01],
      [-65.95, 102.51],
    ])
  ) {
    for (const [a, b, n, h] of [
      [[-52.5, 111.01], [-56.22, 108.65], 1, 4.87],
      [[-56.22, 108.65], [-65.95, 102.51], 3, 5.55],
    ]) {
      const e = elevation(city, ground, face, 977, a, b, stats);
      for (let i = 0; i < n; i++) {
        const s = (i * e.width) / n,
          t = ((i + 1) * e.width) / n;
        const f = Math.max(e.grade(s), e.grade(t));
        if (e.blocked(s, t, f - 0.6, f + 3.1)) continue;
        e.bay(
          s,
          t,
          f - 0.62,
          h,
          'plaster',
          mortar,
          s + 0.57,
          t - 0.57,
          f + 0.68,
          f + 2.8,
          (i + 4) % 8,
          i === 1
        );
        e.transom(s + 0.59, t - 0.59, f + 0.68, f + 2.8);
        e.box(metal, s + 0.32, t - 0.32, f + 2.86, f + 3.01, -0.02, 0.52);
        e.panel(shadow, s, t, f - 0.62, f + 0.55, 0.18);
      }
      for (const edge of [0, e.width - 0.08])
        e.box(sill, edge, edge + 0.08, e.grade(edge) - 0.2, h - 0.1, -0.12, 0.18);
      e.cap(h, -0.2);
    }
  }
  // Coastal brick wing. The white open galleries follow the local
  // brick-and-concrete typology. Exact openings are estimates.
  if (
    anchors(city, 1339, [
      [-176.48, -132.99],
      [-153.62, -119.5],
    ])
  ) {
    const e = elevation(city, ground, face, 1339, [-153.67, -120.39], [-176.45, -134.29], stats);
    for (let level = 0; level < 3; level++) {
      for (let i = 0; i < 9; i++) {
        const s = (i * e.width) / 9,
          t = ((i + 1) * e.width) / 9;
        const z = 0.48 + level * 3.03;
        const gallery = level !== 0 && [1, 2, 5, 6].includes(i);
        if (!level && e.blocked(s, t, -0.45, z + 3.03)) continue;
        const margin = gallery ? 0.37 : 0.76;
        e.bay(
          s,
          t,
          level ? z : -0.45,
          level === 2 ? 10.38 : z + 3.03,
          'brick',
          brick,
          s + margin,
          t - margin,
          z + (gallery ? 0.08 : 0.78),
          z + 2.4,
          (i + level * 3) % 8,
          !gallery && i % 3 === level
        );
        if (gallery) e.gallery(s, t, z);
        if (gallery && level === 2) e.box(cream, s, t, z + 2.95, z + 3.08, -0.16, 1.18);
      }
    }
    for (const edge of [0, e.width - 0.12]) e.box(sill, edge, edge + 0.12, -0.36, 10.32, -1.58, 0.18);
    e.cap(10.38, -1.52);
    if (volume)
      stats.setbackPanels =
        setback(city, face, [-161.4, -121.15, 36.076], [-176.476, -132.994, 35.698], 33.472, 32.671) +
        setback(city, face, [-155.564, -118.863, 35.913], [-161.232, -122.125, 35.93], 33.18, 33.191);
  }
  // Fit short returns independently of the primary facade. A taller wing
  // turns inland at Pereyra, with a lower stair core at the joint.
  function wing(id, a, b, count, levels, height, start, tone) {
    if (!anchors(city, id, [a, b])) return;
    const e = elevation(city, ground, face, id, a, b, stats);
    const rise = (height - start - 0.26) / levels;
    for (let level = 0; level < levels; level++) {
      const z = start + level * rise;
      for (let i = 0; i < count; i++) {
        const s = (e.width * i) / count,
          t = (e.width * (i + 1)) / count;
        if (e.blocked(s, t, z, z + rise)) continue;
        const inset = Math.max(0.39, (t - s - 1.52) / 2);
        const gate = i === 0 && level === 0 && id === 1339;
        e.bay(
          s,
          t,
          z,
          z + rise,
          'brick',
          tone,
          s + inset,
          t - inset,
          z + (gate ? 0.18 : 0.82),
          z + rise - 0.48,
          (i * 5 + level * 3 + id) % 8,
          !gate && (level + i) % 3 === 1
        );
        e.box(sill, s, t, z + rise - 0.13, z + rise, -0.02, 0.235);
        if (gate) e.box(metal, s, t, z + rise - 0.42, z + rise - 0.31, -0.025, 0.82);
      }
    }
    for (const edge of [0, e.width - 0.12]) e.box(sill, edge, edge + 0.12, start, height, -0.08, 0.24);
    e.cap(height, -0.25);
  }
  wing(1339, [-179.04, -135.01], [-182.65, -137.84], 2, 4, 13.42, 0.27, brick);
  wing(1339, [-184.01, -139.5], [-187.49, -139.5], 1, 4, 13.4, 0.27, brick);
  // Only the upper return clears the adjacent roof on Verdi. Leave the
  // party wall below the parapet solid.
  wing(1204, [-77.45, 78.36], [-70.61, 81], 3, 2, 14.74, 8.56, paint(0x965441));
  return stats;
}
