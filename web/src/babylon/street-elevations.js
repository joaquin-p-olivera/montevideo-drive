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
    face('residential-pane', pane, p(0, 0), p(0, 1), p(1, 1), p(1, 0));
    for (const x of [s, t]) box(sill, x - 0.052, x + 0.052, b, h, 0, 0.19);
    for (const x of [s, (s + t) * 0.5, t]) panel(metal, x - 0.029, x + 0.029, b, h, 0.072);
    box(cream, s - 0.11, t + 0.11, b - 0.087, b + 0.02, -0.03, 0.27);
    box(sill, s - 0.08, t + 0.08, h - 0.06, h + 0.08, -0.025, 0.235);
    if (blind) {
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
  function cap(h, back) {
    box(sill, 0, width, h - 0.14, h, back, 0.26);
    box(cream, 0, width, h, h + 0.072, back, 0.33);
  }
  return { width, grade, blocked, box, bay, cap, panel, gallery };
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

export function streetElevations(city, ground, face, covered) {
  const stats = { streetWindows: 0, streetBalconies: 0 };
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
  }
  return stats;
}
