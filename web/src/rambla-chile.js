// Rambla República de Chile immediately east of Solano. The promenade
// faces -s. Preserve each measured plane, including the adjoining front
// halves at t=55.45. Photo references and uncertainties in docs/buceo/costa.
import { CORRUGATED, PLASTER, METAL, GRILLE, SHUTTER, railingGlass } from './exterior.js';
const cream = 0xc6bdab,
  zinc = 0x637379,
  dark = 0x383e41;

export const coastalFronts = [
  [1224, -178.26, 36.39, -179.14, 45.47, 10.05, glazedHouse, -1, 10.15],
  [1225, -178.84, 45.84, -179.78, 55.45, 16.98, balconyWing, -1, 17, 7.22],
  [1226, -179.78, 55.45, -180.95, 65.14, 16.6, balconyWing, -1, 16.59, 7.22],
  [1226, -180.95, 65.14, -168.43, 66.47, 16.59, partyWall, -1, 19.35, 7.22],
  [1227, -179.15, 65.55, -179.85, 72.75, 7.39, gardenHouse, -1, 7.42],
  [1229, -180.96, 75.52, -181.91, 85.47, 6.55, lowTerrace, -1, 6.49],
  [1230, -181.76, 85.5, -182.65, 95.56, 9.74, ochreTerrace, -1, 9.75],
  [1232, -182.7, 95.86, -183.51, 105.37, 9.82, whiteTerrace, -1, 9.86],
];

// Two glazed levels above the gated driveway. The upper row is set
// behind a dark projecting surround, visible from the westbound lanes.
function glazedHouse(box, bay, w, sign, ground) {
  box(w / 2, -0.4, 0.08, w, 10.54, 0.45, 0x777776);
  box(w / 2, -0.36, 0.46, w, 3.53, 0.4, 0x96978b);
  const g = ground(w * 0.27);
  box(w * 0.27, g, 0.76, w * 0.45, 3.05 - g, 0.14, dark, GRILLE);
  box(w * 0.76, 1.16, 0.78, w * 0.39, 1.32, 0.1, dark, GRILLE);
  for (let i = 0; i < 2; i++) {
    const z = 3.2 + 3.23 * i;
    bay(w / 2, z, w - 0.22, 3.07, 0.58 + i * 0.23, 6);
    box(w / 2, z + 1.85, 0.75 + i * 0.23, w - 0.15, 0.07, 0.09, zinc, METAL);
    box(w / 2, z - 0.17, 0.69, w + 0.2, 0.24, 1.66, dark, METAL);
  }
  for (const x of [0, w]) box(x, 6.33, 0.94, 0.15, 3.63, 1.23, dark, METAL);
  box(w / 2, 9.76, 0.87, w + 0.2, 0.23, 1.49, dark, METAL);
}

// Five continuous balcony ribbons. Split the slab at the surveyed seam.
// The outer rail is a separate reflective pane, not part of the back wall.
function balconyWing(box, bay, w, sign, ground) {
  const g = ground();
  box(w / 2, -0.5, 0.24, w + 0.035, 17.46, 1.01, 0x59595b);
  bay(w / 2, g + 0.01, w - 0.55, 2.97 - g, 0.83, 5);
  for (let i = 0; i < 5; i++) {
    const z = 3.13 + i * 2.72;
    for (const x of [w * 0.25, w * 0.75]) bay(x, z + 0.09, w * 0.47, 2.46, 0.83, 3);
    // Reflective edge channel, soffit shadow gap and two jambs to
    // separate the recessed glazing from the slab (1473017900636799).
    box(w / 2, z - 0.19, 1.48, w + 0.06, 0.23, 2.56, cream, PLASTER);
    box(w / 2, z - 0.218, 1.91, w, 0.035, 1.45, 0x655e50, PLASTER);
    box(w / 2, z + 0.04, 2.64, w, 0.065, 0.125, 0x3b4243, METAL);
    for (const u of [0.115, w - 0.115]) box(u, z + 0.04, 1.12, 0.16, 2.49, 0.71, 0x7c756e, PLASTER);
    box(w / 2, z + 0.04, 2.62, w, 0.91, 0.07, railingGlass);
    box(w / 2, z + 0.95, 2.62, w, 0.054, 0.094, zinc, METAL);
    for (let j = 0; j < 5; j++) box((j * w) / 5, z, 2.64, 0.036, 1, 0.065, zinc, METAL);
  }
  box(w / 2, 16.54, 1.47, w + 0.04, 0.29, 2.62, 0x514e49);
  for (const x of [0.24, w - 0.24]) box(x, -0.34, 1.11, 0.29, 3.39, 0.69, cream);
}

function gardenHouse(box, bay, w, sign, ground) {
  box(w / 2, -0.4, 0.12, w, 7.83, 0.45, 0xb5a899);
  bay(w / 2, 4.52, w - 0.5, 2.09, 0.49, 6);
  box(w / 2, 4.23, 0.72, w, 0.19, 1.34, cream);
  box(w / 2, 6.98, 0.61, w, 0.19, 1.19, dark);
  const g = ground();
  bay(w / 2, g + 0.17, w - 0.77, 3.19 - g, 0.47, 4);
  box(w / 2, 3.43, 0.83, w, 0.21, 1.84, 0x72685b);
  for (const x of [0.15, w - 0.15]) box(x, -0.35, 0.86, 0.25, 4.59, 1.4, cream);
}

// The east party wall is blank up to the setback above the last balcony.
function partyWall(box, bay, w) {
  box(w / 2, 6.86, 0.16, w, 9.87, 0.5, 0xd6caac, PLASTER);
  box(w / 2, 16.64, 0.31, w, 0.105, 0.46, 0xb6aa95, PLASTER);
  box(w * 0.59, 16.73, 0.13, w * 0.82, 2.67, 0.39, 0xb6aa95, PLASTER);
  box(w * 0.59, 19.37, 0.32, w * 0.82, 0.12, 0.79, dark);
}

// Lower houses towards the east. End the railings at each party wall.
function lowTerrace(box, bay, w, sign, ground) {
  box(w / 2, -0.57, 0.14, w, 7.12, 0.44, 0xafa084);
  bay(w / 2, ground() + 0.12, w - 0.55, 2.61, 0.49, 6);
  bay(w / 2, 3.54, w - 0.61, 2.43, 0.49, 5);
  box(w / 2, 3.17, 0.69, w, 0.2, 1.65, 0x766655);
  box(w / 2, 6.34, 0.6, w, 0.18, 1.51, 0x574e48);
  for (const x of [0.13, w - 0.13]) box(x, -0.3, 0.83, 0.25, 3.63, 1.42, cream);
}

function ochreTerrace(box, bay, w, sign, ground) {
  box(w / 2, -0.42, 0.13, w, 10.18, 0.48, 0xb09976);
  bay(w / 2, ground() + 0.06, w - 0.86, 2.77, 0.58, 6);
  for (const z of [3.44, 6.48]) {
    for (const x of [0.25 * w, 0.75 * w]) bay(x, z + 0.1, w * 0.41, 2.39, 0.49, 3);
    box(w / 2, z - 0.19, 0.97, w, 0.21, 2.03, cream);
    box(w / 2, z + 0.02, 1.88, w, 0.87, 0.05, dark, GRILLE);
    box(w / 2, z + 0.88, 1.88, w, 0.05, 0.08, dark, METAL);
  }
  box(w / 2, 9.49, 0.68, w, 0.21, 1.77, dark);
}

function whiteTerrace(box, bay, w, sign, ground) {
  box(w / 2, -0.52, 0.12, w, 10.37, 0.48, 0xd7d3c9);
  bay(w / 2, ground() + 0.1, w - 0.63, 2.74, 0.54, 5);
  for (const z of [3.32, 6.48]) {
    for (let j = 0; j < 3; j++) {
      const x = (w * (j + 0.5)) / 3;
      bay(x, z + 0.43, 2.04, 1.99, 0.52, 2);
      if (j === 1) box(x, z + 0.5, 0.66, 1.91, 1.88, 0.06, cream, SHUTTER);
    }
    box(w / 2, z - 0.19, 0.74, w, 0.25, 1.84, cream);
    box(w / 2, z + 0.06, 1.57, w, 0.83, 0.07, dark, GRILLE);
  }
  box(w / 2, 9.65, 0.44, w, 0.17, 0.99, dark);
}

// Arrascaeta. The newer hoarding does not establish the roof or floor
// count of a replacement building. Retain the IM 2024 volumes behind it.
export const arrascaetaFronts = [
  [1235, -187.39, 138.01, -187.52, 142.89, 16.18, seaBalconies, -1, 16.17],
  [1235, -184.49, 137.33, -185.01, 144.57, 19.04, seaRear, -1, 19.06],
  [1236, -185.92, 148.04, -186.46, 154.87, 6.85, lowApartments, -1, 7.19],
  [1237, -187.46, 155.03, -188.26, 163.87, 6.89, lowApartments, -1, 6.77],
  [1238, -189.62, 164.29, -190.92, 173.08, 7.05, lowApartments, -1, 7.06],
];
coastalFronts.push(...arrascaetaFronts);

// Match the fence to the garden boundary, about 15 m forward of the wall.
// The markers are existing fence and gate starts in the same s,t system.
export const boundaries = [
  {
    id: 1236,
    edge: [-201.81, 143.92, -202.74, 153.88],
    build: yard,
    markers: [
      [-202.74, 153.88],
      [-202.22, 148.34],
      [-202.27, 148.84],
    ],
  },
  {
    id: 1237,
    edge: [-202.74, 153.88, -203.65, 163.75],
    build: works,
    markers: [
      [-203.67, 163.95],
      [-203.16, 158.42],
      [-203.2, 158.91],
    ],
  },
  {
    id: 1238,
    edge: [-203.65, 163.75, -204.45, 173.2],
    build: driveway,
    markers: [
      [-204.45, 173.2],
      [-204.26, 170.88],
      [-204.03, 168.08],
      [-204.3, 171.38],
      [-204.06, 168.57],
    ],
  },
];

function seaBalconies(box, bay, w, sign, ground) {
  box(w / 2, ground() - 0.45, 0.08, w, 16.6 - ground(), 0.2, 0xd4cfc1);
  box(w / 2, ground(), 0.24, w * 0.64, 2.86 - ground(), 0.12, dark, GRILLE);
  for (let floor = 0; floor < 4; floor++) {
    const z = 3.18 + floor * 3.19;
    bay(w / 2, z, w - 0.36, 2.77, 0.21, 4);
    box(w / 2, z - 0.23, 0.54, w + 0.15, 0.27, 1.3, 0xbab5a8);
    box(w / 2, z + 0.04, 1.11, w, 0.92, 0.055, railingGlass);
    box(w / 2, z + 0.96, 1.11, w, 0.055, 0.078, dark, METAL);
    for (const f of [0.015, 0.5, 0.985]) box(w * f, z + 0.04, 1.11, 0.055, 0.95, 0.075, zinc, METAL);
  }
  box(w / 2, 15.77, 0.55, w + 0.15, 0.4, 1.3, cream);
}

function seaRear(box, bay, w) {
  box(w / 2, -0.28, 0.08, w, 19.31, 0.22, 0xd3cbba);
  for (let i = 0; i < 5; i++) bay(w - 0.6, 3.58 + 3.19 * i, 0.87, 1.9, 0.2, 1);
  bay(w * 0.44, 16.24, w * 0.65, 2.44, 0.2, 4);
  box(w / 2, 18.84, 0.27, w, 0.2, 0.64, cream);
}

function lowApartments(box, bay, w, sign, ground) {
  box(w / 2, ground() - 0.36, 0.075, w, 7.11 - ground(), 0.2, 0xbfb5a1);
  box(w / 2, 3.21, 0.38, w, 0.33, 0.96, 0xe0dbce);
  box(w / 2, 6.43, 0.34, w, 0.27, 0.91, 0xd3d0c4);
  for (const u of [w * 0.27, w * 0.73]) {
    bay(u, ground() + 0.32, w * 0.4, 2.53, 0.19, 3);
    bay(u, 3.57, w * 0.4, 2.54, 0.22, 3);
    box(u, 5.41, 0.35, w * 0.4, 0.77, 0.09, 0xc1bfba, SHUTTER);
  }
  box(w / 2, 3.53, 0.8, w, 1.06, 0.06, zinc, GRILLE);
}

const marine = 0x2c4f5a;
function yard(box, bay, w, sign, ground) {
  const z = ground();
  box(w / 2, z - 0.32, 0, w, 1.23, 0.23, 0xb9b8a5, PLASTER);
  box(w / 2, z + 0.91, 0, w, 0.1, 0.3, cream);
  box(w / 2, z + 1.01, 0, w, 1.37, 0.07, marine, GRILLE);
  box(w / 2, z + 2.38, 0, w, 0.06, 0.08, marine, METAL);
  for (const f of [0.01, 0.34, 0.67, 0.99]) box(w * f, z - 0.15, 0, 0.13, 2.62, 0.15, marine, METAL);
}

function works(box, bay, w, sign, ground) {
  const z = ground();
  box(1, z - 0.26, 0, 2, 2.83, 0.14, 0x1c303a, METAL);
  box(1, z + 2.56, 0, 2, 0.1, 0.24, zinc, METAL);
  box(1, z + 1.95, 0.12, 1.65, 0.42, 0.1, 0x101718, METAL);
  box(1 + w / 2, z - 0.32, 0, w - 2, 3.27, 0.12, 0x254458, CORRUGATED);
  sign('HEATCABLE', z + 1.56, 0.092, '#c39263', '#462722', 3.68, 2.45, 0.96);
  sign('CAT', z + 1.59, 0.092, '#e1b92c', '#18181a', 6.61, 1.58, 1.04);
}

function driveway(box, bay, w, sign, ground) {
  const z = ground();
  box(1.55, z - 0.35, 0, 3.1, 3.3, 0.12, 0x26485a, CORRUGATED);
  box((w + 3.1) / 2, z - 0.21, 0, w - 3.1, 2.37, 0.09, 0xbabbb1, GRILLE);
  for (const u of [3.1, w - 0.1]) box(u, z - 0.12, 0, 0.18, 2.47, 0.18, 0xa9a89e, METAL);
}
