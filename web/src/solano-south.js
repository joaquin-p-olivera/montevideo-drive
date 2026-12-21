// East side of Solano. Referenced to the Verdi origin in solano.js.
// Increasing u runs uphill (left in the lateral Mapillary sequence).
import { PLASTER, BRICK, METAL, SLIP_TILE, STONE, SHUTTER, GRILLE, RAIL } from './exterior.js';

const cream = 0xd2c3aa,
  iron = 0x393736,
  white = 0xdcd7cd;
export const southFronts = [
  [1058, -41.84, 13.5, -33.65, 13.45, 6.82, greyPair, 1, 6.48],
  [1054, -51.28, 13.78, -42.64, 13.61, 12.1, brickCourtyard, 1, 9.04],
  [1052, -59.37, 14.12, -51.28, 14.29, 11.81, verticalGlass, 1, 11.76],
  [1217, -117.01, 14.52, -108.28, 14.44, 10.25, loggias, 1, 10.28],
  [1215, -125.4, 14.35, -117.04, 14.09, 9.82, stoneFlats, 1, 9.83],
  [1213, -135.44, 14.46, -125.4, 14.66, 11.86, stripes, 1, 11.82],
  [1211, -141.35, 14.46, -135.44, 14.39, 7.67, peachHouse, 1, 7.66],
];

// IM access points are retained in the source. Suppress only the default
// door or awning at the rebuilt opening when its two wall anchors match.
const access = new Map([
  [1058, [-38.31, 13.4]],
  [1054, [-48.03, 13.9]],
  [1052, [-55.51, 14.2]],
  [1217, [-112.62, 14.4]],
  [1215, [-121.31, 14.0]],
  [1213, [-130.72, 14.5]],
]);
export function replacesSouthDetail(ids, s, t) {
  if (ids.includes(1052) && Math.hypot(s + 55.3, t - 13.6) < 0.18) return true;
  for (const [id, [a, b]] of access) if (Math.hypot(s - a, t - b) < 0.22 && ids.includes(id)) return true;
  return false;
}

// Front yards fall towards the coast. Step the masonry base rather than
// letting a horizontal fence float at the downhill end.
function yard(box, threshold, start, end, depth, stone) {
  const n = Math.ceil((end - start) / 2.5),
    w = (end - start) / n;
  for (let i = 0; i < n; i++) {
    const x = start + w * (i + 0.5),
      z = threshold(x, depth);
    if (stone) box(x, z - 0.39, depth, w + 0.01, 0.94, 0.23, 0x947a67, STONE);
    box(x, z + (stone ? 0.55 : -0.19), depth, w, stone ? 1.22 : 1.96, 0.08, iron, GRILLE);
    box(x - w / 2, z - 0.28, depth, 0.065, 2.1, 0.09, iron, METAL);
  }
  box(end, threshold(end, depth) - 0.28, depth, 0.065, 2.1, 0.09, iron, METAL);
}

// 773686743516258 / 152436433518996. Three deep bays, closed above,
// barred at the intermediate level. The right end has a brick spandrel.
function loggias(box, bay, w, sign, ground) {
  box(w / 2, -0.25, 0.09, w, 10.53, 0.42, 0x69534a);
  const step = w / 3;
  for (let i = 0; i < 3; i++) {
    const x = (i + 0.5) * step;
    const g = ground(x);
    bay(x, g + 0.04, step - 0.32, 3.65 - g, 0.39, 2);
    bay(x, 4.05, step - 0.28, 2.5, 0.38, 3);
    box(x, 4.02, 1.04, step - 0.18, 2.6, 0.055, iron, GRILLE);
    box(x, 4.05, 1.08, step - 0.17, 0.86, 0.055, cream, RAIL);
    bay(x, 7.13, step - 0.24, 2.49, 0.84, 3);
    box(x, 8.98, 0.95, step - 0.24, 0.054, 0.1, white);
    if (!i) box(x, 7.07, 0.97, step - 0.22, 0.73, 0.09, 0x854934, BRICK);
    else box(x, 7.06, 1.19, step - 0.18, 0.83, 0.06, iron, GRILLE);
  }
  for (let i = 0; i <= 3; i++) box(i * step, -0.1, 0.74, 0.19, 10.32, 0.82, cream);
  for (const z of [3.71, 6.65, 9.74]) box(w / 2, z, 0.66, w, 0.34, 1.14, cream);
  yard(box, ground, 0, 3, 5.37, true);
  yard(box, ground, 3, 6.2, 5.37, false);
  yard(box, ground, 6.2, w, 5.37, true);
}

// 152436433518996. Vertical rectangular cladding extends to the parapet between rendered neighbours.
function stoneFlats(box, bay, w, sign, ground) {
  box(w / 2, -0.3, 0.29, w, 10.15, 0.76, 0x827779, SLIP_TILE);
  for (const x of [w * 0.27, w * 0.73]) {
    for (const z of [4.39, 7.48]) {
      bay(x, z, 1.88, 1.47, 0.74, 2);
      // Recessed returns and pale heads in the vertical tile face.
      for (const side of [-1, 1]) box(x + side * 0.97, z - 0.06, 0.78, 0.075, 1.58, 0.24, 0x908682, PLASTER);
      box(x, z + 1.44, 0.84, 2.02, 0.11, 0.28, white, PLASTER);
      box(x, z - 0.095, 0.84, 2.02, 0.08, 0.34, 0x999086, STONE);
    }
    const z = ground(x);
    bay(x, z + 0.55, 1.8, 2, 0.74, 2);
  }
  box(w * 0.27, 4.98, 0.88, 1.77, 0.84, 0.07, white, SHUTTER);
  box(w * 0.73, 7.64, 0.88, 0.85, 1.24, 0.07, cream, SHUTTER);
  const g = ground();
  bay(w / 2, g, 1.26, 2.52, 0.75, 1);
  box(w / 2 - 0.47, g + 0.87, 0.894, 0.036, 0.59, 0.072, iron, METAL);
  box(w / 2, g - 0.1, 0.88, 1.39, 0.12, 0.58, 0x918b85, STONE);
  yard(box, ground, 0, w * 0.41, 5.16, true);
  yard(box, ground, w * 0.41, w * 0.59, 5.16, false);
  yard(box, ground, w * 0.59, w, 5.16, true);
}

function stripes(box, bay, w, sign, ground) {
  box(w / 2, -0.27, 0.11, w, 12.13, 0.49, cream);
  for (let i = 0; i < 3; i++) {
    const z = 3.1 + i * 2.88;
    box(w / 2, z, 0.39, w, 0.63, 0.14, 0x908679, PLASTER);
    box(w / 2, z - 0.053, 0.44, w, 0.053, 0.27, 0x847966, PLASTER);
    for (const x of [w * 0.49, w * 0.83]) {
      bay(x, z + 0.9, 2, 1.44, 0.54, 2);
      box(x, z + 2.33, 0.63, 2.1, 0.099, 0.28, cream, PLASTER);
      for (const side of [-1, 1]) box(x + side * 1.035, z + 0.84, 0.51, 0.071, 1.56, 0.39, cream, PLASTER);
    }
    bay(w * 0.162, z + 0.66, 2.92, 2.22, 0.58, 3);
    box(w * 0.162, z + 1.4, 0.73, 2.89, 0.045, 0.07, white);
  }
  const g = ground();
  box(w / 2, -0.2, 0.46, w, 3.26, 0.23, 0x716960);
  for (const x of [1.7, w - 1.8]) bay(x, g + 0.51, 2.54, 1.62, 0.66, 3);
  bay(w / 2, g, 1.74, 2.94 - g, 0.66, 2);
  for (const x of [3.76, 6.27]) box(x, -0.1, 0.97, 0.26, 3.17, 1.38, cream);
  yard(box, ground, 0, 3.7, 5.42, true);
  yard(box, ground, 3.7, w, 5.42, false);
  gateRoof(box, 5, ground(5, 5.42) + 2.05, 5.42);
}

function gateRoof(box, x, z, d) {
  for (const side of [-1, 1]) {
    box(x + side * 0.83, z - 2.45, d, 0.1, 2.49, 0.11, iron, METAL);
    box(x + side * 0.46, z + 0.21, d, 1.13, 0.085, 1.16, 0x77796c, METAL, -side * 0.48);
  }
}

function peachHouse(box, bay, w, sign, ground) {
  box(w / 2, -0.25, 0.11, w, 7.93, 0.54, 0xd5a18b);
  bay(w / 2, 4.15, 3.05, 2.31, 0.51, 3);
  box(w / 2, 3.93, 1.02, 4.46, 0.18, 1.78, 0x714439);
  box(w / 2, 4.11, 1.86, 4.38, 0.87, 0.07, iron, GRILLE);
  box(w / 2, 7.41, 0.64, w + 0.14, 0.18, 1.47, 0x86534a);
  const g = ground();
  box(w / 2, g, 0.54, w - 0.75, 3.55 - g, 0.17, 0x6d4a3d, SHUTTER);
  yard(box, ground, 0, w, 5.28, false);
  gateRoof(box, w - 1, ground(w - 1, 5.28) + 2.04, 5.28);
}

// North of Mahoma. The paired windows and long rendered belt continue
// towards the grey block on 1047. Retain the municipal fence line.
function greyPair(box, bay, w) {
  box(w / 2, -0.1, 0.18, w, 6.97, 0.66, 0x918b81);
  for (const x of [w * 0.25, w * 0.75]) {
    bay(x, 4.54, 2.01, 1.46, 0.59, 2);
    bay(x, 1.64, 2.21, 1.98, 0.59, 3);
    box(x, 1.55, 0.78, 2.29, 2.07, 0.09, iron, GRILLE);
    box(x, 3.01, 0.75, 2.12, 0.6, 0.06, cream, SHUTTER);
  }
  bay(w / 2, 1.11, 1.13, 2.46, 0.6, 1);
  box(w / 2, 3.62, 0.63, w, 0.26, 0.41, 0xb4a990);
  box(w / 2, 6.66, 0.48, w, 0.17, 0.34, iron);
}

function brickCourtyard(box, bay, w, sign, ground) {
  const red = 0x773d31;
  // The high return belongs to the stairwell, not the whole frontage.
  box(w / 2, -0.1, 0.24, w, 6.43, 0.82, red, BRICK);
  box(w - 1.52, 5.99, 0.26, 3.05, 3.07, 0.89, red, BRICK);
  box(0.31, 0.12, 0.36, 0.62, 12.01, 0.63, red, BRICK);
  bay(w - 1.6, 6.67, 1.12, 1.85, 0.86, 1);
  bay(w - 2.27, 4.09, 2.45, 1.64, 0.86, 3);
  bay(2.69, 3.79, 3.21, 2.05, 0.87, 3);
  bay(2.38, 1.18, 3.21, 2.36, 0.87, 2);
  box(w - 2.23, 1.19, 0.94, 3.08, 2.48, 0.15, 0x4a3028, SHUTTER);
  box(2.71, 5.99, 1.22, 4.3, 0.21, 1.22, iron);
  for (const x of [1, 2.7, 4.4]) box(x, 6.12, 1.64, 0.055, 1.16, 0.07, iron, METAL);
  box(2.7, 7.22, 1.64, 3.49, 0.07, 0.07, iron, METAL);
  yard(box, ground, 0, 3.36, 5.03, false);
  yard(box, ground, 3.36, 5.15, 5.03, false);
  yard(box, ground, 5.15, w, 5.03, true);
  gateRoof(box, 4.26, ground(4.26, 5.03) + 2.08, 5.03);
}

// Vertical glazed stacks either side of the ochre central panel.
function verticalGlass(box, bay, w) {
  box(w / 2, -0.1, 0.13, w, 11.93, 0.52, 0xb4a182);
  box(w / 2, 0.04, 0.45, w, 2.89, 0.16, 0x5a4840);
  for (const x of [w * 0.27, w * 0.73]) box(x, 0.23, 0.61, 3.21, 2.46, 0.13, iron, SHUTTER);
  for (let level = 0; level < 3; level++) {
    const z = 3 + level * 2.92;
    bay(w / 2, z + 0.72, 2.69, 1.57, 0.53, 2);
    for (const x of [1.26, w - 1.26]) {
      bay(x, z + 0.13, 2.26, 2.68, 0.65, 3);
      box(x, z + 0.87, 0.79, 2.28, 0.05, 0.08, iron, METAL);
      box(x, z + 0.05, 0.94, 2.28, 0.97, 0.06, iron, GRILLE);
    }
    box(w / 2, z, 0.56, w, 0.14, 1.06, 0x958879);
  }
  box(w / 2, 11.68, 0.43, w, 0.18, 0.88, cream);
}
