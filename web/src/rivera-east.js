// Rivera from the last Diamantis tower to Asturias. Local s,t axes and
// builder contract as in solano.js. Evidence in docs/buceo/rivera.
import { BRICK, METAL, RAIL, GRILLE, SHUTTER } from './exterior.js';

const sand = 0xc7bba7,
  ivory = 0xd5d0c0,
  graphite = 0x464744,
  zinc = 0x777b78;
import { turquoise } from './velazco.js';
export const riveraEast = [
  [131, 78.73, 375.93, 77.41, 381.52, 8.31, turquoise, -1, 7.83],
  [597, 200.95, 87.32, 196.32, 120.23, 13.56, assemblyHall, 1, 13.55],
  [597, 196.32, 120.23, 176.14, 118.1, 13.55, passage, 1, 13.65],
  [900, 83.03, 100.32, 81.98, 111.79, 13.38, recesses, 1, 13.3],
  [903, 82.06, 111.81, 80.11, 114.47, 16.49, balconies, 1],
  [903, 80.11, 114.47, 80.81, 118.11, 16.49, service, 1],
  [903, 80.81, 118.11, 80.04, 129.22, 16.49, screens, 1],
  [903, 80.04, 129.22, 78.85, 131.24, 16.49, curve, 1, 16.48],
  [903, 78.85, 131.24, 69.17, 136.17, 16.48, returnBays, 1, 16.46],
  [903, 69.17, 136.17, 59.77, 140.98, 16.46, sideScreens, 1, 16.43],
  [903, 59.77, 140.98, 54.2, 143.81, 16.43, service, 1, 16.42],
  [618, 60.26, 168.28, 65.92, 168.2, 13.03, sideWing, 1],
  [618, 65.5, 165.54, 74.78, 166.43, 13.02, cornerWing, 1, 13.03],
  [618, 74.78, 166.43, 73.55, 185.79, 13.03, whiteFlats, 1, 13.09],
  [500, 100.62, 223.95, 98.81, 232.46, 6.42, redHouse, -1, 6.4],
  [514, 98.81, 232.46, 97.21, 248.13, 6.05, schoolFront, -1, 6.08],
  [514, 97.21, 248.13, 110.43, 250.41, 6.08, schoolReturn, -1, 6.11],
  [616, 70.45, 215.32, 69.52, 225.25, 8.21, creamHouse, 1, 8.37],
  [622, 69.16, 225.95, 68.06, 242.19, 5.69, tiledHouse, 1, 5.43],
  [622, 67.87, 243.3, 61.62, 243.18, 5.67, tiledSide, 1, 6.2],
  [622, 61.31, 247.16, 59.69, 243.88, 3.71, lowReturn, 1, 3.67],
  [592, 55.58, 264.14, 63.74, 263.86, 9.77, salmonReturn, 1, 12.17],
  [592, 63.74, 263.86, 65.46, 265.12, 12.17, roundCorner, 1, 12.16],
  [592, 65.46, 265.12, 64.36, 269.99, 12.16, salmonTower, 1, 12.02],
  [592, 64.36, 269.99, 63.55, 274.87, 9.86, terrace, 1, 9.88],
  [593, 63.35, 275.58, 60.97, 284.93, 7.66, garage, 1, 7.92],
  [287, 93.9, 273.18, 92.31, 280.11, 6.39, stopHouse, -1, 6.3],
];

// Use the very same accepted segments for excluding inferred balconies,
// window shaders and door props. A changed roof disables only its own row.
const builders = new Set(riveraEast.map((row) => row[6]));
export function riveraSegments(rows) {
  return rows.filter((row) => builders.has(row[6])).map((row) => row.slice(0, 5));
}
export function nearFront(segments, id, s, t, radius) {
  return segments.some(([mesh, a, b, c, d]) => {
    if (id !== null && mesh !== id) return false;
    const u = c - a,
      v = d - b;
    const f = Math.max(0, Math.min(1, ((s - a) * u + (t - b) * v) / (u * u + v * v)));
    return (s - a - u * f) ** 2 + (t - b - v * f) ** 2 < radius * radius;
  });
}

function shutter(box, x, z, w, h, d) {
  box(x, z, d, w, h, 0.065, 0xbab9ad, SHUTTER);
}
function rail(box, x, z, w, d) {
  box(x, z, d, w, 0.91, 0.05, graphite, RAIL);
  box(x, z + 0.91, d, w, 0.05, 0.07, zinc, METAL);
}
function grille(box, x, z, w, h, d) {
  box(x, z, d, w, h, 0.065, graphite, GRILLE);
  box(x, z + h, d, w, 0.06, 0.08, zinc, METAL);
}

function recesses(box, bay, w, sign, ground) {
  box(w / 2, -0.2, 0.04, w, 13.55, 0.26, 0xa39985);
  for (let i = 0; i < 3; i++) {
    const z = 3.81 + 3.08 * i;
    for (let j = 0; j < 3; j++) {
      const x = (w * (j + 0.5)) / 3;
      bay(x, z, w / 3 - 0.45, 2.58, 0.23, 3);
      const h = [
        [0.29, 2.43, 2.43],
        [1.4, 0.37, 0.27],
        [0.22, 2.22, 0.8],
      ][i][j];
      shutter(box, x, z + 2.56 - h, w / 3 - 0.54, h, 0.39);
      rail(box, x, z, w / 3 - 0.28, 0.89);
    }
    box(w / 2, z - 0.24, 0.56, w, 0.22, 1.13, ivory);
  }
  for (let i = 0; i <= 3; i++) box(0.16 + ((w - 0.32) * i) / 3, 3.52, 0.56, 0.32, 9.67, 1.1, sand);
  box(w / 2, 12.91, 0.63, w, 0.29, 1.4, sand);
  const g = ground();
  bay(w / 2, g, w - 0.68, 3.5 - g, 0.26, 6);
  grille(box, w / 2, g, w, 2.32, 1.16);
}

// Five levels behind the rounded envelope. Keep one floor datum across
// the short chamfer, projecting galleries and the Arrascaeta return.
function podium(box, bay, w, ground) {
  box(w / 2, -0.37, -0.05, w + 0.04, 16.81, 0.69, ivory);
  const g = ground();
  bay(w / 2, g, w - 0.38, 3.09 - g, 0.38, Math.ceil(w / 2.1));
  box(w / 2, g - 0.34, 0.95, w, 0.55, 0.17, sand);
  grille(box, w / 2, g + 0.21, w, 2.46, 0.95);
}
function balconies(box, bay, w, sign, ground) {
  podium(box, bay, w, ground);
  for (let i = 0; i < 5; i++) {
    const z = 3.26 + i * 2.56;
    bay(w / 2, z, w - 0.39, 2.19, 0.43, 2);
    box(w / 2, z - 0.19, 0.82, w, 0.22, 1.69, zinc);
    rail(box, w / 2, z, w, 1.62);
  }
}
function service(box, bay, w, sign, ground) {
  podium(box, bay, w, ground);
  for (let i = 0; i < 5; i++) {
    const z = 3.96 + i * 2.56;
    bay(w * 0.57, z, 1.12, 1.34, 0.39, 1);
    if (i === 0 || i === 2) {
      box(w * 0.22, z - 0.2, 0.58, 0.78, 0.52, 0.48, 0xaaa99d, METAL);
      box(w * 0.22, z - 0.14, 0.83, 0.57, 0.39, 0.04, zinc, GRILLE);
    }
  }
}
function screens(box, bay, w, sign, ground) {
  podium(box, bay, w, ground);
  for (let i = 0; i < 5; i++) {
    const z = 3.51 + i * 2.56;
    for (const f of [0.16, 0.84]) {
      bay(w * f, z, w * 0.25, 1.98, 0.37, 3);
      if (f === 0.84 && i > 0) shutter(box, w * f, z + 0.23, w * 0.24, 1.74, 0.52);
      else rail(box, w * f, z, w * 0.25, 0.62);
    }
    for (const f of [0.41, 0.59]) box(w * f, z, 0.39, w * 0.16, 2.04, 0.12, 0x6c6a61, SHUTTER);
  }
}
function curve(box, bay, w, sign, ground) {
  podium(box, bay, w, ground);
  for (let i = 0; i < 5; i++) bay(w / 2, 3.6 + i * 2.56, w - 0.34, 1.86, 0.42, 2);
}
function returnBays(box, bay, w, sign, ground) {
  podium(box, bay, w, ground);
  for (let i = 0; i < 5; i++) {
    const z = 3.35 + i * 2.56;
    for (const x of [1.08, w - 1.2]) bay(x, z + 0.47, 1.04, 1.31, 0.4, 1);
    bay(w * 0.64, z, 2.97, 2.13, 0.44, 3);
    box(w * 0.64, z - 0.18, 0.79, 3.21, 0.2, 1.68, ivory);
    rail(box, w * 0.64, z, 3.21, 1.57);
  }
}
function sideScreens(box, bay, w, sign, ground) {
  podium(box, bay, w, ground);
  for (let i = 0; i < 5; i++) {
    const z = 3.53 + i * 2.56;
    for (const f of [0.28, 0.72]) {
      bay(w * f, z, w * 0.39, 2, 0.43, 3);
      box(w * f, z + 0.14, 0.62, w * 0.39, 1.87, 0.06, zinc, RAIL);
    }
  }
}

// Opposite corner. Three upper rows, red entrance brow and long
// horizontal openings along Arrascaeta.
function wing(box, bay, w, ground, columns) {
  box(w / 2, -0.3, -0.06, w + 0.04, 13.32, 1.14, 0xcac8bd);
  const g = ground();
  bay(w / 2, g, w - 0.48, 3.22 - g, 0.61, Math.ceil(w / 2.1));
  for (let j = 0; j < columns; j++) {
    const x = (w * (j + 0.5)) / columns;
    box((j * w) / columns + 0.16, g - 0.25, 0.77, 0.31, 3.61 - g, 0.68, ivory);
    for (let i = 0; i < 3; i++) {
      const z = 4.08 + i * 2.99;
      const width = (w / columns) * 0.61;
      bay(x, z, width, 1.63, 0.62, 2);
      if ((i + j) % 3 !== 1) shutter(box, x, z + 0.21, width - 0.14, 1.39, 0.77);
    }
  }
}
function whiteFlats(box, bay, w, sign, ground) {
  wing(box, bay, w, ground, 6);
  box(2.12, 2.9, 1.11, 4.24, 0.43, 1.54, 0x813e34, METAL);
}
function cornerWing(box, bay, w, sign, ground) {
  wing(box, bay, w, ground, 3);
  box(w - 1.86, 2.9, 1.11, 3.72, 0.43, 1.54, 0x813e34, METAL);
}
function sideWing(box, bay, w, sign, ground) {
  wing(box, bay, w, ground, 2);
}

// North side. Keep the existing gate gaps and stepped fence line.
function redHouse(box, bay, w) {
  box(w / 2, -0.2, 0.08, w, 6.58, 0.43, 0x914d3b);
  bay(w * 0.57, 3.79, w * 0.65, 1.4, 0.42, 5);
  box(w * 0.57, 5.19, 0.48, w * 0.65 + 0.18, 0.1, 0.23, ivory);
  box(w / 2, 5.99, 0.63, w, 0.19, 1.62, graphite, METAL);
  box(w * 0.16, 0.09, 0.36, 2.14, 5.89, 0.15, 0x413936);
}

function banded(box, bay, w, n) {
  box(w / 2, -0.42, 0.07, w, 6.45, 0.97, 0xd2c6a5);
  box(w / 2, 2.75, 0.59, w, 0.19, 0.11, 0x8f4737);
  box(w / 2, 5.79, 0.68, w, 0.16, 0.77, zinc, METAL);
  for (let i = 0; i < n; i++) {
    const x = (w * (i + 0.5)) / n;
    bay(x, 3.71, 1.46, 1.46, 0.65, 2);
    bay(x, 0.95, 1.54, 1.23, 0.65, 2);
    grille(box, x, 0.94, 1.6, 1.29, 0.84);
  }
}
function schoolFront(box, bay, w) {
  banded(box, bay, w, 4);
  box(2, 3.17, 0.92, 0.82, 0.54, 0.53, ivory, METAL);
  box(2, 3.21, 1.21, 0.61, 0.43, 0.05, graphite, GRILLE);
}
function schoolReturn(box, bay, w) {
  banded(box, bay, w, 3);
  box(w - 1.63, 2.49, 1.02, 3.26, 0.22, 1.64, 0x934632, METAL);
}
function creamHouse(box, bay, w) {
  box(w / 2, -0.2, 0.09, w, 8.45, 0.88, ivory);
  box(w / 2, 7.81, 0.73, w, 0.25, 1.58, sand);
  for (let j = 0; j < 3; j++) bay((w * (j + 0.5)) / 3, 5.32, 1.76, 1.96, 0.66, 2);
  // The driveway shutter is already in props.houses.
  bay(w * 0.23, 2.56, 2.44, 1.56, 0.62, 3);
}

// The tiled hip roof is part of the city mesh. Stop the cladding below
// its eave rather than filling the roof triangle with a second storey.
function tiledHouse(box, bay, w) {
  box(w / 2, -0.25, 0.14, w, 5.61, 1.11, 0xcebea2);
  box(w / 2, 5.22, 0.72, w, 0.15, 0.63, 0x8f4936);
  for (const f of [0.17, 0.48, 0.84]) {
    bay(w * f, 2.19, 2.78, 2.63, 0.79, 2);
    shutter(box, w * f, 2.77, 2.62, 1.98, 0.94);
  }
}
function tiledSide(box, bay, w) {
  box(w / 2, -0.35, 0.02, w, 5.98, 1.41, sand);
  bay(w * 0.34, 2.15, 2.36, 2.58, 0.81, 2);
  shutter(box, w * 0.34, 3.19, 2.25, 1.49, 0.95);
  box(w / 2, 5.39, 0.72, w, 0.14, 0.5, clay);
}
function lowReturn(box, bay, w) {
  box(w / 2, -0.35, 0.04, w, 4.01, 0.62, sand);
  bay(w / 2, 1.25, 2.36, 1.91, 0.44, 2);
  grille(box, w / 2, 1.22, 2.46, 1.99, 0.59);
}

// The salmon house steps down from the glazed roof room to an open
// terrace above the east wing. The stair climbs parallel to Rivera.
const salmon = 0xc48770,
  clay = 0xa66854;
function salmonReturn(box, bay, w) {
  box(w / 2, -0.2, 0.09, w, 9.97, 1.31, salmon);
  for (const z of [4.12, 7.1]) {
    for (const x of [w * 0.31, w * 0.77]) {
      bay(x, z, 1.65, 1.48, 0.85, 2);
      shutter(box, x, z + 0.67, 1.53, 0.8, 0.99);
    }
  }
  box(w / 2, 6.38, 0.78, w, 0.17, 0.87, clay);
  box(w / 2, 9.61, 0.78, w, 0.18, 0.87, clay);
}
function roundCorner(box, bay, w) {
  box(w / 2, -0.1, 0.06, w + 0.12, 12.2, 0.51, salmon);
  for (const z of [4.13, 7.1, 10.04]) {
    bay(w / 2, z, w - 0.32, 1.52, 0.4, 2);
    if (z < 10) shutter(box, w / 2, z + 0.3, w - 0.43, 1.2, 0.56);
  }
  for (const z of [6.38, 9.61, 11.94]) box(w / 2, z, 0.39, w + 0.48, 0.17, 0.87, clay);
}
function salmonTower(box, bay, w, sign, ground) {
  box(w / 2, -0.25, 0.16, w + 0.06, 12.28, 1.24, salmon);
  for (const z of [4.18, 7.14]) {
    bay(w * 0.33, z, 1.97, 1.47, 0.89, 2);
    shutter(box, w * 0.33, z + 0.33, 1.84, 1.12, 1.04);
    box(w * 0.71, z, 0.86, 0.79, 0.52, 0.53, sand, METAL);
    box(w * 0.71, z + 0.07, 1.15, 0.53, 0.38, 0.06, zinc, GRILLE);
  }
  bay(w * 0.42, 10.05, 3.79, 1.54, 0.91, 4);
  for (const z of [6.38, 9.61, 11.94]) box(w / 2, z, 0.58, w + 0.12, 0.18, 1.12, clay);
  const g = ground();
  box(w * 0.86, 3.65, 0.88, 0.94, 2.19, 0.12, graphite);
  for (let i = 0; i < 12; i++) {
    const top = g + ((3.65 - g) * (i + 1)) / 12;
    box(0.88 + i * 0.29, g - 0.47, 1.28, 0.3, top - g + 0.47, 1.3, salmon);
    box(0.88 + i * 0.29, top, 1.28, 0.33, 0.055, 1.33, clay);
  }
  box(w - 0.6, g - 0.36, 1.29, 1.2, 4.01 - g, 1.32, salmon);
  rail(box, w - 0.6, 3.65, 1.2, 1.98);
  const run = 0.29 * 11,
    rise = ((3.65 - g) * 11) / 12;
  for (const i of [0, 5, 11])
    box(0.88 + i * 0.29, 3.65 - rise * (1 - i / 11), 1.98, 0.05, 0.94, 0.05, zinc, METAL);
  box(
    0.88 + run / 2,
    4.55 - rise / 2,
    1.98,
    Math.hypot(run, rise),
    0.06,
    0.065,
    zinc,
    METAL,
    Math.atan2(rise, run)
  );
}
function terrace(box, bay, w) {
  box(w / 2, -0.15, 0.12, w, 9.99, 1.31, salmon);
  for (const z of [1.73, 4.24, 7.18]) {
    for (const f of [0.26, 0.74]) bay(w * f, z, 1.57, 1.32, 0.87, 2);
  }
  box(w / 2, 6.38, 0.88, w, 0.16, 0.81, clay);
  box(w / 2, 9.61, 0.88, w, 0.17, 0.81, clay);
  rail(box, w / 2, 9.85, 0.82 + w * 0.81, 0.89);
}
function garage(box, bay, w, sign, ground) {
  const g = ground();
  box(w / 2, -0.26, 0.18, w, 7.96, 0.87, 0xb3afa7);
  box(w / 2, 4.99, 0.68, w, 0.35, 0.41, 0x746766);
  bay(w / 2, 5.58, w * 0.69, 1.34, 0.73, 4);
  box(w * 0.51, g, 0.69, w * 0.71, 4.84 - g, 0.12, graphite, METAL);
  shutter(box, w * 0.51, g + 0.03, w * 0.68, 4.66 - g, 0.81);
  box(w / 2, 4.68, 1.05, w, 0.24, 1.76, 0x62443d, METAL);
}
function stopHouse(box, bay, w) {
  box(w / 2, -0.38, 0.07, w, 6.65, 0.39, 0xc8c4b7);
  bay(w * 0.47, 3.5, 3.88, 1.79, 0.35, 3);
  bay(w * 0.47, 0.79, 4.18, 1.93, 0.35, 4);
  grille(box, w * 0.47, 0.77, 4.34, 2, 0.54);
}

// The far end of mesh 597 faces Asamblea and Pasaje 11 de Agosto.
// Keep the stepped gable above the two tall glazed levels.
function hall(box, bay, w, count, depth) {
  box(w / 2, -0.4, 0, w, 3.04, depth * 2, ivory);
  box(w / 2, 2.64, 0, w, 10.9, depth * 2, 0xab5842, BRICK);
  box(w / 2, 2.61, depth, w, 0.14, 0.24, 0x99442b, BRICK);
  const pitch = w / count;
  for (let j = 0; j < count; j++) {
    const x = pitch * (j + 0.5),
      width = pitch * 0.61;
    box(x, 3.09, depth + 0.03, width + 0.31, 9.07, 0.15, graphite, METAL);
    for (let i = 0; i < 2; i++) {
      const z = 3.2 + i * 5.03;
      bay(x, z, width, 3.79, depth + 0.14, 2);
      if (i || j % 3 === 0) shutter(box, x, z + 2.15, width - 0.1, 1.59, depth + 0.27);
      box(x, z + 0.08, depth + 0.34, width, 0.93, 0.05, graphite, RAIL);
    }
    box(x, 7.05, depth + 0.14, width, 1.11, 0.14, sand);
  }
}
function assemblyHall(box, bay, w) {
  hall(box, bay, w, 8, 0.23);
  for (let i = 0; i < 13; i++) bay((w * (i + 0.5)) / 13, 1.04, 1.66, 0.87, 0.32, 2);
}
function passage(box, bay, w) {
  // Surveyed sawtooth reaches 1.4 m beyond the chord near s=190.
  // Recess the stepped masonry above the lintel toward the roof ridge.
  hall(box, bay, w, 4, 1.54);
  for (const [i, h] of [0, 0.86, 1.93, 2.92, 3.95, 4.38, 3.52, 2.62, 1.67, 0.74].entries()) {
    if (!h) continue;
    box((w * (i + 0.5)) / 10, 13.54, 0, w / 10, h, 2.96, 0xab5842, BRICK);
  }
}
