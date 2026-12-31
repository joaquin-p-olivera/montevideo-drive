import { lobbies } from './rivera-lab/diamantis.js';
import { bay, bayAnchor, cutBay } from './rivera-lab/solano-bay.js';
import * as Geo from './geometry/index.js';
import {
  neighboringShops,
  counterFront,
  residentialBay,
  cutEntrance,
  shopReturn,
  cornerDisplays,
  upperGrilles,
  pharmacyEdge,
  podiumReturns,
} from './rivera-lab/corner-returns.js';
import { Joinery } from './joinery.js';
import { moreAccess, devoto, northReturn } from './more-access.js';
import { cornerBalconies, moreFront, moreReturn } from './more-buceo.js';
import { blocks as streetBlocks, blockFronts, blockName } from './buceo-blocks.js';
import { riveraEast, riveraSegments, nearFront } from './rivera-east.js';
import { arrascaetaFronts, boundaries, coastalFronts } from './rambla-chile.js';
import { southFronts, replacesSouthDetail } from './solano-south.js';
import {
  railingGlass,
  GRILLE,
  RAIL,
  loadTiled,
  exteriorMaterial,
  PLASTER,
  BRICK,
  TIMBER,
  METAL,
  STONE,
  SHUTTER,
} from './exterior.js';
import { shopGlass } from './shop-glass.js';
// Surveyed street elevations. Coordinates are metres along Verdi -> Rivera (s)
// and to the right of that axis (t). See pipeline/solano.md for evidence.
import { shopSigns } from './solano-signs.js';

const origin = [-33.72234, 116.12997];
const north = [-0.59271852, 0.80540968];
function point(s, t) {
  return [origin[0] + s * north[0] + t * north[1], origin[1] + s * north[1] - t * north[0]];
}

export function solanoStation(x, y) {
  const dx = x - origin[0],
    dy = y - origin[1];
  return [dx * north[0] + dy * north[1], dx * north[1] - dy * north[0]];
}

const concrete = 0x998679,
  ivory = 0xd4cec0,
  shadow = 0x292729;
const steel = 0x515154,
  glass = 0x364551,
  rust = 0x933e30;

// Endpoints from projected LoD walls. Each builder works in its own wall plane.
// Positive depth points out into the street. No changes to roof or collision data.
const elevations = [
  ...blockFronts,
  ...southFronts,
  ...coastalFronts,
  ...riveraEast,
  // Verdi / Arrascaeta. The brick corner steps back before the long east wing.
  [607, 23.08, 188, 14.95, 191.45, 22.2, verdiReturn, -1, 22.19],
  [607, 14.95, 191.45, 14.48, 197.32, 22.19, verdiReturn, -1, 22.32],
  [608, 13.09, 204.71, 13.75, 236.37, 30.85, verdiFence, -1],
  [745, -14.8, 191.77, -5.13, 193.02, 25.88, verdiSide, 1, 25.74],
  // Diamantis. Different terrain heights, same podium elevation (~14.8 m).
  [725, ...lobbies[0], 1.59, diamantis, -1, 1.57],
  [606, ...lobbies[1], 4.18, diamantis, -1],
  [568, ...lobbies[2], 5.4, diamantis, -1, 5.39],
  // Transverse streets can override the outward normal and the far eave.
  [868, 6.7, 13.4, 6.8, 22.2, 8.9, verdiCorner, -1, 8],
  [868, 6.8, 22.2, 6.9, 31, 8, verdiCorner, -1],
  [745, -5.1, 193, -5.2, 207.4, 25.7, verdiBands, 1, 25.8],
  [864, 127.9, -34.1, 127.9, -28.9, 17.4, pharmacyWing, -1],
  [864, 128.2, -16.5, 143.8, -11.7, 75.7, towerLobby],
  [460, 241.78, 7.35, 230.29, 7.22, 5.36, carlotta('solano'), -1, 5.31],
  [460, 230.29, 7.22, 228.86, 8.88, 5.31, carlotta('door'), -1],
  [460, 228.86, 8.88, 227.97, 15.28, 5.31, carlotta('asamblea'), -1],
  [565, 231.26, -23.44, 231.57, -11.2, 5.01, assemblyCorner('asamblea'), -1, 5.31],
  [565, 231.57, -11.2, 232.88, -9.61, 5.31, assemblyCorner('door'), -1, 5.32],
  [565, 232.88, -9.61, 241.55, -10.41, 5.32, assemblyCorner('solano'), -1, 5.14],
  [566, 241.55, -10.41, 251.05, -10.52, 5.84, magentaFront, -1],
  [597, 173, 7.7, 191, 7.4, 13.8, brickHall],
  [597, 191, 7.4, 210.1, 7, 13.8, brickEntrance, 1, 14.3],
  [856, 126.1, -88, 127.3, -71.9, 25.5, riveraBrick, -1, 25.6],
  [879, 91.9, 15.8, 89.9, 21.6, 8.8, orangeCorner, 1],
  [1201, -56, -13.6, -49.5, -13.4, 4.4, hedgeHouse, -1, 4.5],
  [1203, -49.5, -13.5, -42.9, -13.1, 4.8, garageHouse],
  [1048, -71.2, 13.0, -68.1, 12.3, 4.6, gableHouse, 1, 6.4],
  [1050, -68.1, 12.3, -59.4, 12.2, 7.2, archHouse],
  [1208, -20, -13.8, -7.1, -13.8, 7.2, iceCream],
  [1047, -33.6, 14.2, -13.5, 14, 8.4, greyBlock],
  [1196, -67.4, -15.1, -58.9, -14.5, 10.7, pairedFlats],
  [1193, -76, -15.5, -67.7, -14.2, 10.9, pairedFlats],
  [1189, -85.1, -12.7, -76.2, -12.6, 7.2, redBay],
  [1187, -93.2, -12.8, -85.4, -12.3, 8, parkHouse],
  [1209, -176.1, 13.9, -145.9, 13, 16.9, seafront],
  [980, 34.8, -15.4, 44.1, -14.2, 13.3, apartments],
  [978, 25.5, -14.3, 34.7, -13.8, 10, redHouse],
  [982, 53.2, -10.6, 62.6, -10.6, 5.8, bakery],
  [870, 25.3, 14.5, 33.7, 14.4, 9.5, balconyHouse],
  [872, 34.6, 14.8, 48.8, 14.5, 7, ribbonHouse],
  [868, 7.5, 13.2, 14.8, 13.2, 8.9, hardware],
  [869, 16.7, 12.6, 23.9, 12.6, 7.25, salon],
  [873, 49.1, 14.1, 55.1, 13.5, 7, twinWindows],
  [874, 56.4, 14.5, 63.5, 14.5, 7.15, shutterHouse],
  [875, 63.4, 7.7, 69.9, 7.7, 3.35, kiosk],
  [876, 70.8, 13.2, 79, 13.9, 9.1, insetHouse],
  [879, 80.2, 13.9, 91.7, 15.2, 8.85, terrace],
  [981, 44.1, -14.4, 53.4, -14.2, 7.2, courtyard],
  [983, 62.6, -9.5, 71.7, -9.8, 4.3, butcher],
  [977, 7.5, -9.11, 18.22, -9.11, 4.97, bar],
  [977, 18.22, -9.11, 21.88, -9.12, 5.05, optical],
  [977, 21.9, -9.1, 25.2, -9.1, 5.85, opticalTower],
  [978, 25.2, -9.1, 33.8, -9.1, 4.05, deli],
  [980, 44.1, -14.2, 44.6, -22.5, 13.3, partyWall],
];

function addRetailCorner(city, ground, rows) {
  // The exported mesh has a gap here. The orthophoto shows one continuous
  // low roof, with retail on both streets. Never cover a replacement mesh.
  const infill = [],
    correction = [];
  for (let i = 0; i < ground.roofTop.length; i++) {
    const x = ((i % ground.nx) + 0.5) * ground.cell - ground.w / 2 - origin[0];
    const y = ground.h / 2 - (Math.floor(i / ground.nx) + 0.5) * ground.cell - origin[1];
    const s = x * north[0] + y * north[1],
      t = x * north[1] - y * north[0];
    if (s >= 69 && s <= 102 && t < -7 && t > -72) correction.push([i, s, t]);
    if (s >= 73 && s <= 94 && t >= -29 && t <= -11) infill.push(i);
  }
  if (infill.length && infill.every((i) => !ground.roofTop[i])) {
    // A roof plateau at 18.3 m leaked into the exported DTM here. Bound
    // the sidewalk by the adjacent road grade, retaining the 15 cm curb.
    // Along Rivera the leak runs ~60 m north of the corner, and the sidewalk climbs with Rivera's own
    // grade (about 4 %), so that side follows the Rivera carriageway instead of Solano's.
    const solano = (s, t) => ground.heightAt(...point(s, -4)) + 0.16 + Math.max(0, -t - 11) * 0.018;
    const rivera = (s, t) => ground.heightAt(...point(106, t)) + 0.16 + 0.02 * Math.max(0, 100.5 - s);
    const grade = (s, t) => {
      if (s < 94 || t > -11) return solano(s, t);
      // Blend over the first metres of Rivera so the corner stays continuous.
      const k = Math.min(1, (-11 - t) / 6);
      return solano(s, t) * (1 - k) + rivera(s, t) * k;
    };
    const base = grade(86, -11);
    ground.height = ground.height.slice();
    ground.roofTop = ground.roofTop.slice();
    ground.flags = ground.flags.slice();
    const inInfill = new Set(infill);
    const targets = correction.map(([, s, t]) => grade(s, t)); // sample before editing the DTM
    correction.forEach(([k, s, t], j) => {
      if (t <= -38 && s < 92) return; // beyond the corner block: Rivera strip only
      if (!ground.roofTop[k]) ground.height[k] = Math.min(ground.height[k], targets[j]);
      // Sidewalk around the shops has no IM mesh: mark it paved so the terrain shows plain paving,
      // not the orthophoto of the roof that leaked into the DTM.
      if (!inInfill.has(k) && !ground.roofTop[k]) ground.flags[k] |= 4;
    });
    // Curb vertices share XY but not Z. Apply the same displacement to
    // the upper and lower vertices so the curb keeps its vertical face.
    for (const key of ['curb_pos', 'sidewalk_pos']) {
      const points = (city.arrays[key] = city.arrays[key].slice());
      const shifts = new Map(),
        affected = [];
      for (let k = 0; k < points.length; k += 3) {
        const x = points[k] - origin[0],
          y = points[k + 1] - origin[1];
        const s = x * north[0] + y * north[1],
          t = x * north[1] - y * north[0];
        if (s < 69 || s > 105 || t >= -5 || t <= -72 || (t <= -38 && s < 92)) continue;
        const xy = points[k] + ',' + points[k + 1];
        // The rounded curb crosses both edges of the DTM correction. Cap
        // the whole arc, including its outer vertices over the road.
        const cap = Math.min(grade(s, t) + 0.02, ground.heightAt(points[k], points[k + 1]) + 0.16);
        shifts.set(xy, Math.max(shifts.get(xy) ?? 0, points[k + 2] - cap));
        affected.push([k, xy]);
      }
      for (const [k, xy] of affected) points[k + 2] -= shifts.get(xy);
    }
    // The IM sidewalk layer has no polygon in front of the Rivera side of the shops: pave it with the
    // same sidewalk mesh, from the shop front to just short of the curb, following the corrected grade.
    {
      const pos = Array.from(city.arrays.sidewalk_pos),
        idx = Array.from(city.arrays.sidewalk_idx);
      const strip = (S0, S1, T0, T1) => {
        const step = 0.5;
        const ns = Math.ceil((S1 - S0) / step),
          nt = Math.ceil((T1 - T0) / step);
        const first = pos.length / 3;
        for (let j = 0; j <= nt; j++)
          for (let i = 0; i <= ns; i++) {
            const [px, py] = point(S0 + ((S1 - S0) * i) / ns, T0 + ((T1 - T0) * j) / nt);
            pos.push(px, py, ground.heightAt(px, py) + 0.03);
          }
        for (let j = 0; j < nt; j++)
          for (let i = 0; i < ns; i++) {
            const a = first + j * (ns + 1) + i,
              b = a + 1,
              c = a + ns + 1,
              d = c + 1;
            idx.push(a, b, c, b, d, c);
          }
      };
      strip(93.9, 100.2, -70, -10.6);
      strip(84, 93.9, -11, -8.6);
      strip(93.9, 98.3, -10.6, -8.6);
      city.arrays.sidewalk_pos = Float32Array.from(pos);
      city.arrays.sidewalk_idx = Uint32Array.from(idx);
    }
    rows.push(
      [null, 73, -11, 84, -11, 4.4, shops, -1, 4.4, base],
      [null, 84, -11, 94, -11, 4.8, express, -1, 4.8, base],
      [null, 94, -29, 94, -11, 4.8, expressSide, 1, 4.8, base]
    );
    for (const i of infill) ground.roofTop[i] = Math.ceil(base + 4.8);
    // North of Grido the IM layer has no building either: a two-storey house whose ground-floor
    // wall carries the "Felices los que trabajan" mural (Street View, March 2025).
    const muralBase = grade(94.5, -36.5) - 0.1;
    rows.push([null, 94, -44, 94, -29, 6.4, muralHouse, 1, 6.4, muralBase]);
    for (const [k, s, t] of correction)
      if (s >= 87.5 && s <= 94 && t <= -29 && t >= -44 && !ground.roofTop[k])
        ground.roofTop[k] = Math.ceil(muralBase + 6.4);
  }
}

// Boundary lines are parallel to the pavement, independent of the setback
// and rotation of each building. Match the front specifically (980 also has a side).
const streetFronts = [
  { front: apartments, build: apartmentGate, start: 34.78, end: 44, fences: [38.63, 43.83], gates: [39.13] },
  {
    front: courtyard,
    build: courtyardGate,
    start: 44,
    end: 53.16,
    fences: [47.97, 52.14],
    gates: [48.46, 52.62],
  },
];
const streetT = -9.08;

// Front-yard props generated over the leaked Rivera DTM sit on the curb line and at roof height
// (no fences there in Street View): drop fences, gates and garage doors in that strip.
export function pruneSolanoHouses(houses, surveyed = [], ground) {
  if (!houses) return houses;
  const inStrip = (x, y) => {
    const dx = x - origin[0],
      dy = y - origin[1];
    const s = dx * north[0] + dy * north[1],
      t = dx * north[1] - dy * north[0];
    return s > 94 && s < 104.5 && t < -28 && t > -76;
  };
  const out = {};
  for (const [key, items] of Object.entries(houses)) out[key] = items.filter((it) => !inStrip(it[0], it[1]));
  // Only replace inferred fences when the corresponding LiDAR fronts matched.
  const anchors = surveyed.find((m) => m.userData.solanoAnchors)?.userData.solanoAnchors || [];
  // Only retire a shutter at a rebuilt vehicle entrance on a matched wall.
  const gates = [];
  for (const [id, [a, b, c, d], , , , , , , , gate] of Object.values(streetBlocks).flat()) {
    if (!gate || !anchors.includes(id)) continue;
    const f = gate[0] / Math.hypot(c - a, d - b);
    gates.push(point(a + f * (c - a), b + f * (d - b)));
  }
  if (out.garages)
    out.garages = out.garages.filter(([x, y]) => !gates.some(([px, py]) => Math.hypot(x - px, y - py) < 0.7));
  const at = (s, t) => {
    const xy = point(s, t);
    return [...xy, ground.heightAt(...xy)];
  };
  if (surveyed.some((m) => m.userData.labels?.includes('Devoto express'))) {
    out.fences.push(
      [...point(145, -9.79), 13.54, ...point(156.4, -9.79), 13.23, 6, 0.39, 0.39, 0.34, 0.44],
      [...point(169.9, -12.96), 13.39, ...point(173.55, -12.96), 13.39, 6, 0.39, 0.39, 0.34, 0.47]
    );
  }
  const angle = Math.atan2(north[1], north[0]);
  const near = (x, y, s, t) => {
    const [px, py] = point(s, t);
    return Math.hypot(x - px, y - py) < 0.2;
  };
  const coast = surveyed.find((m) => m.userData.arrascaeta)?.userData.arrascaeta || [];
  for (const { id, markers } of boundaries) {
    if (!coast.includes(id)) continue;
    for (const key of ['fences', 'gates'])
      out[key] = out[key].filter(([x, y]) => !markers.some(([s, t]) => near(x, y, s, t)));
  }
  const east = surveyed.find((m) => m.userData.riveraSegments)?.userData.riveraSegments || [];
  // Rivera and Asturias. Match fence starts independently on each side
  // of the corner so a missing return retains the original yard there.
  for (const [id, start, starts] of [
    [
      514,
      232.46,
      [
        [90.1, 251.5],
        [91.3, 241],
      ],
    ],
    [514, 248.13, [[102.3, 253.5]]],
    [
      500,
      223.95,
      [
        [92.4, 231.5],
        [92.9, 226.7],
      ],
    ],
  ]) {
    if (!east.some(([mesh, , t]) => mesh === id && t === start)) continue;
    out.fences = out.fences.map((f) =>
      starts.some(([s, t]) => near(f[0], f[1], s, t)) ? [...f.slice(0, 6), 5, 0.77, 0.72, 0.6] : f
    );
  }
  if (east.some(([id, , t]) => id === 622 && t === 225.95)) {
    out.fences.push([...at(75.83, 225.99), ...at(73.64, 245.36), 5, 0.53, 0.48, 0.4]);
  }
  if (east.some(([id, , t]) => id === 592 && t === 265.12)) {
    for (const [a, b, c, d] of [
      [69.6, 266.4, 69.1, 270],
      [68.88, 271.2, 68.2, 275.6],
    ]) {
      out.fences.push([...at(a, b), ...at(c, d), 4, 0.73, 0.48, 0.38, 1.65]);
    }
  }
  const replaced = surveyed.find((m) => m.userData.streetFronts)?.userData.streetFronts || [];
  for (const { start, fences, gates } of streetFronts) {
    if (!replaced.includes(start)) continue;
    out.fences = out.fences.filter(([x, y]) => !fences.some((s) => near(x, y, s, streetT)));
    out.gates = out.gates.filter(([x, y]) => !gates.some((s) => near(x, y, s, streetT)));
  }
  // Mapillary 220541769510163 and 777724386225853 show open forecourts.
  // Match individual exported starts, including the two adjacent at s=56.
  for (const [id, starts, gates] of [
    [
      873,
      [
        [48.97, 7.5],
        [53.12, 7.46],
      ],
      [52.62],
    ],
    [
      874,
      [
        [56.28, 7.43],
        [58.58, 7.4],
        [60.33, 7.39],
      ],
      [58.08, 59.83],
    ],
  ]) {
    if (!anchors.includes(id)) continue;
    out.fences = out.fences.filter(([x, y]) => !starts.some(([s, t]) => near(x, y, s, t)));
    out.gates = out.gates.filter(([x, y]) => !gates.some((s) => near(x, y, s, 7.42)));
    if (id === 873) {
      for (const [l, r] of [
        [49, 50.7],
        [55.05, 56.25],
      ]) {
        out.fences.push([...at(l, 7.5), ...at(r, 7.5), 4, 0.83, 0.76, 0.45, 0.61]);
        const edge = l === 49 ? l : r;
        out.fences.push([...at(edge, 7.6), ...at(edge, 11.9), 4, 0.83, 0.76, 0.45, 0.61]);
      }
    } else {
      out.fences.push([...at(56.5, 7.42), ...at(60.55, 7.38), 4, 0.55, 0.25, 0.19, 0.31]);
      out.fences.push([...at(63.26, 7.42), ...at(63.26, 11.9), 4, 0.55, 0.25, 0.19, 0.54]);
    }
  }
  // Fences and short hedge runs from the IM frontage and the May 2026
  // sequence. Keep the existing pedestrian and driveway gaps clear.
  if (anchors.includes(1227) && anchors.includes(1229)) {
    for (const [i, f] of out.fences.entries()) {
      if (near(f[0], f[1], -195.3, 74.2) || near(f[0], f[1], -194.8, 68.7))
        out.fences[i] = [...f.slice(0, 6), 3, 0.46, 0.41, 0.36];
      if (near(f[0], f[1], -196.3, 84.2) || near(f[0], f[1], -195.8, 78.7))
        out.fences[i] = [...f.slice(0, 6), 0, 0.71, 0.65, 0.53];
    }
  }
  for (const [id, l, r] of [
    [1230, 85.1, 95.0],
    [1232, 95.1, 104.9],
  ]) {
    if (!anchors.includes(id)) continue;
    const edge = (t) => at(-188.15 - 0.097 * t, t);
    for (const [a, b] of [
      [l, l + 3.3],
      [l + 6.57, r],
    ])
      out.fences.push([...edge(a), ...edge(b), 0, 0.78, 0.74, 0.65]);
    out.gates.push([...edge(l + 4.94), angle - Math.PI / 2 - 0.097, 3.25, 1]);
  }
  if (anchors.includes(1071)) {
    // Recessed yard east of the narrow house on Verdi. The 2020 view
    // (1166591350420680) shows ironwork over masonry. Keep the path to
    // the municipal entrance at t=68 clear of both fence and shrubs.
    const edge = (t) => at(-7.69 + 0.022 * (t - 66.5), t);
    for (const [a, b] of [
      [66.5, 67.25],
      [68.75, 78.96],
    ])
      out.fences.push([...edge(a), ...edge(b), 0, 0.78, 0.75, 0.69]);
    out.gates.push([...edge(68), angle - Math.PI / 2 + 0.022, 1.5, 0]);
    for (const [a, b, height] of [
      [69.2, 71.6, 1.36],
      [72, 74.2, 1.16],
      [74.4, 75.9, 1.42],
    ])
      out.fences.push([...at(-8.48, a), ...at(-8.48, b), 6, 0.38, 0.42, 0.28, height]);
  }
  if (anchors.includes(1050)) {
    // Mapillary 464049454858865: vehicle gate under the canopy, central
    // low sill and a narrower gate on the opposite side.
    out.fences = out.fences.filter(([x, y]) => !near(x, y, -68.1, 8.3) && !near(x, y, -63.3, 8.3));
    out.gates = out.gates.filter(([x, y]) => !near(x, y, -63.8, 8.3));
    out.gates.push([...at(-61.52, 8.34), angle, 3.65, 1], [...at(-66.6, 8.34), angle, 1.94, 0]);
    out.fences.push([...at(-65.55, 8.34), ...at(-63.42, 8.34), 1, 0.83, 0.79, 0.66]);
  }
  if (anchors.includes(1048)) {
    // Raised garden wall either side of the covered pedestrian gate.
    for (const [i, f] of out.fences.entries()) {
      if (near(f[0], f[1], -70.37, 8.23) || near(f[0], f[1], -73.66, 8.17)) {
        out.fences[i] = [...f.slice(0, 6), 0, 0.62, 0.55, 0.5];
      }
    }
  }
  if (anchors.includes(1201)) {
    // Mapillary 479488139994010: two clipped hedges flank the entrance.
    out.fences = out.fences.filter(([x, y]) => !near(x, y, -49.9, -9.2) && !near(x, y, -54.8, -9.3));
    out.fences.push([...at(-58.9, -9.3), ...at(-56, -9.3), 0, 0.86, 0.82, 0.76]);
    for (const [start, end] of [
      [-56, -54.83],
      [-53.83, -49.9],
    ]) {
      out.fences.push([...at(start, -9.3), ...at(end, -9.3), 3, 0.84, 0.78, 0.67]);
    }
  }
  return out;
}

// One continuous tiled apron between the pharmacy and the municipal sidewalk.
// Each section pairs a facade point with its outer edge in local metres.
// Adjacent segments share vertices so the bends have no triangular gaps.
function pavePharmacy(city, ground, level) {
  const sections = [
    [127.9, -34.1, 117.63, -34.44],
    [127.9, -28.9, 117.3, -29.46],
    [127.1, -28.7, 117.17, -27.69],
    [123.6, -24.8, 116.94, -24.16],
    [124.9, -18.9, 116.18, -13.0],
    [128.2, -16.5, 123.44, -9.59],
    [143.8, -11.7, 143.22, -9.67],
  ];
  // Select the inner IM edge in walking order, including the diagonal
  // cut at the corner. Reuse its actual indices and elevations at the seam.
  const pos = Array.from(city.arrays.sidewalk_pos),
    idx = Array.from(city.arrays.sidewalk_idx);
  const edge = new Map();
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i] - origin[0],
      y = pos[i + 1] - origin[1];
    const s = x * north[0] + y * north[1],
      t = x * north[1] - y * north[0];
    if (s < 116 || s > 143.3 || t < -34.5 || t > -9.4) continue;
    const expected = t < -13 ? 116.175 - 0.068 * (t + 13) : Math.min(-9.59, s - 129.2);
    if (Math.abs((t < -13 ? s : t) - expected) < 0.12) edge.set(x + ',' + y, { s, t, index: i / 3 });
  }
  const rim = [...edge.values()].sort((a, b) => a.s + a.t - (b.s + b.t));
  const stops = sections.map(([, , s, t]) => rim.findIndex((v) => Math.hypot(v.s - s, v.t - t) < 0.08));
  if (stops.some((v, i) => v < 0 || (i && v <= stops[i - 1]))) return;
  const across = 10;
  let previous;
  for (let k = 1; k < sections.length; k++) {
    const a = sections[k - 1],
      b = sections[k];
    for (let j = stops[k - 1] + (k === 1 ? 0 : 1); j <= stops[k]; j++) {
      const u = (j - stops[k - 1]) / (stops[k] - stops[k - 1]);
      const [x, y] = point(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u);
      const end = rim[j].index,
        row = [];
      for (let i = 0; i < across; i++) {
        const f = i / across;
        const px = x + (pos[3 * end] - x) * f,
          py = y + (pos[3 * end + 1] - y) * f;
        const z = level + 0.045 + (pos[3 * end + 2] - level - 0.045) * f;
        row.push(pos.length / 3);
        pos.push(px, py, Math.max(z, ground.heightAt(px, py) + 0.045));
      }
      row.push(end);
      if (previous)
        for (let i = 0; i < across; i++) {
          idx.push(previous[i], previous[i + 1], row[i], row[i], previous[i + 1], row[i + 1]);
        }
      previous = row;
    }
  }
  city.arrays.sidewalk_pos = Float32Array.from(pos);
  city.arrays.sidewalk_idx = Uint32Array.from(idx);
}

export function matchedElevations(city) {
  const { wall_pos: pos, wall_bld: ids } = city.arrays;
  // Check the actual segment, including elevation, in case a future export
  // renumbers parcels or replaces the mesh.
  const candidates = new Map(elevations.map(([id]) => [id, []]));
  for (let i = 0; i < ids.length; i++) candidates.get(ids[i])?.push(3 * i);
  const matches = (id, a, b, h) =>
    candidates
      .get(id)
      .some((i) => Math.hypot(pos[i] - a, pos[i + 1] - b, pos[i + 2] - city.buildings[id][0] - h) < 0.18);
  const rows = elevations.filter(
    ([id, s, t, end, offset, h, , , endHeight = h]) =>
      matches(id, ...point(s, t), h) && matches(id, ...point(end, offset), endHeight)
  );
  return { rows, matches };
}

export function solanoDetails(
  city,
  ground,
  night = { value: 0 },
  auditOwners,
  frontage = false,
  block = false,
  street = false,
  storefront = null,
  blockSites = null,
  foldedShop = false
) {
  const openings = [];
  const lettering = [];
  const joinery = new Joinery();
  const profiles = [],
    columns = [],
    boxes = [],
    grilles = [],
    rails = [],
    panes = [],
    signs = [],
    details = [],
    anchors = [];
  const { rows, matches } = matchedElevations(city);
  const towers = rows.filter((row) => row[6] === diamantis);
  if (towers.length === 3) {
    const garden = diamantisGarden(city);
    if (garden) details.push(garden);
    // Fill only the two intervals between the measured tower footprints.
    for (const [i, left] of towers.slice(0, 2).entries()) {
      const right = towers[i + 1];
      rows.push([null, left[3], left[4], right[1], right[2], 0, podium, -1, 0, 14.8]);
    }
  }
  if (
    towers.some(([id]) => id === 725) &&
    matches(725, ...point(152.71, 15.82), 1.59) &&
    rows.some((row) => row[6] === brickHall) &&
    matches(597, ...point(170.66, 9.15), 13.05)
  ) {
    const s0 = 125,
      s1 = 169.8,
      t = 11.1,
      base = 14.8;
    const edge = arcadePavement(city);
    if (edge) {
      const stairLevel = edge.find(([s]) => s >= 160)[1] + 0.01;
      const build = (box, bay, w, sign, threshold) =>
        diamantisArcade(box, bay, w, threshold, stairLevel - base);
      rows.push([null, s0, t, s1, t, 0, build, 1, 0, base]);
      const [roof, rail] = arcadeRoof(s0, s1, t, base, stairLevel);
      roof.userData.apron = edge;
      details.push(roof, rail);
    }
  }
  const coast = rows.filter((row) => arrascaetaFronts.includes(row));
  for (const {
    id,
    edge: [s, t, end, offset],
    build,
  } of boundaries) {
    if (!coast.some((row) => row[0] === id)) continue;
    const base = ground.heightAt(...point((s + end) / 2, (t + offset) / 2));
    rows.push([null, s, t, end, offset, 0, build, -1, 0, base]);
  }
  const replaced = [];
  for (const { front, build, start, end } of streetFronts) {
    if (!rows.some((row) => row[6] === front)) continue;
    const base = ground.heightAt(...point((start + end) / 2, streetT));
    rows.push([null, start, streetT, end, streetT, 0, build, -1, 0, base]);
    replaced.push(start);
  }
  if (rows.some(([id]) => id === 983)) addRetailCorner(city, ground, rows);
  if (block && rows.some((r) => r[6] === orangeCorner) && rows.some((r) => r[6] === terrace))
    rows.push([879, 92.05, 12.09, 93.85, 16.47, 0, cutEntrance, 1]);
  const pharmacyLevel = ground.heightAt(...point(125, -20));
  if (
    rows.some(([id, , , , , , build]) => id === 864 && build === towerLobby) &&
    matches(864, ...point(123.6, -24.8), 75.7)
  ) {
    pavePharmacy(city, ground, pharmacyLevel);
    const station = (x, y) => {
      const dx = x - origin[0],
        dy = y - origin[1];
      return [dx * north[0] + dy * north[1], dx * north[1] - dy * north[0]];
    };
    if (moreAccess(city, point, station))
      rows.push(
        [null, 143.8, -11.6, 160.37, -11.6, 0, devoto, -1, 0, 13.98],
        [null, 160.37, -14.28, 173.94, -14.28, 0, northReturn, -1, 0, 12.98]
      );
    // Ground floor round the curved corner of the same tower, continuing the Solano storefront.
    const z = city.buildings[864][0];
    rows.push(
      [null, 127.1, -28.7, 123.6, -24.8, 4, towerCorner, -1, 4, z],
      [null, 123.6, -24.8, 124.9, -18.9, 4, towerCorner, -1, 4, z],
      [null, 124.9, -18.9, 128.2, -16.5, 4, towerCorner, -1, 4, z]
    );
  }

  for (const [id, s, t, end, offset, , build, side = Math.sign(t), , z] of rows) {
    const [x, y] = point(s, t),
      [ex, ey] = point(end, offset);
    // The LiDAR base is below the public entrance. Keep one continuous
    // datum for the pharmacy band, without moving the tower or balconies.
    const pharmacy = build === towerLobby || build === towerCorner || build === pharmacyWing;
    const base = build === diamantis ? 14.8 : pharmacy ? pharmacyLevel : (z ?? city.buildings[id]?.[0]);
    const length = Math.hypot(ex - x, ey - y);
    const dx = (ex - x) / length,
      dy = (ey - y) / length;
    const angle = Math.atan2(dy, dx);
    joinery.baseline(x, y, base, dx, dy, side);
    // Dimensions use the bottom of each part and its centre in plan.
    const replace = storefront && id === 879 && build === terrace && length > bay.right;
    const box = replace ? (...args) => cutBay(emitBox, ...args) : emitBox;
    function emitBox(u, bottom, depth, w, h, d, color, finish, tilt = 0, rise = 0) {
      if (finish === undefined) {
        const wall = w > 0.6 && h > 0.55 && color !== shadow;
        finish = color === steel ? METAL : wall ? PLASTER : 0;
      }
      if (!tilt) joinery.front(u, bottom, depth + d / 2, w, h, color, finish);
      const matrix = new Geo.Pose().makeRotationY(angle);
      if (tilt) matrix.multiply(new Geo.Pose().makeRotationZ(tilt));
      matrix.scale(new Geo.Point(w, h, d));
      // A roof-following wall has vertical ends. Its horizontal span
      // remains the measured chord in plan, even on a steep gable.
      if (rise) matrix.elements[1] = rise;
      matrix.setPosition(
        x + dx * u - side * dy * depth,
        base + bottom + h / 2,
        -y - dy * u - side * dx * depth
      );
      // Optional test provenance. Do not allocate an ID stream at runtime.
      auditOwners?.set(matrix, id);
      if (finish === PROFILE) profiles.push([matrix, color]);
      else if (finish === ROUND) columns.push([matrix, color]);
      else if (finish === RAIL) rails.push([matrix, color]);
      else if (finish === GRILLE) grilles.push([matrix, color]);
      else if (color === glass || color === railingGlass) panes.push([matrix, color, bottom]);
      else boxes.push([matrix, color, finish, u - w / 2, bottom, w, h, tilt ? 0 : d, depth + d / 2]);
    }
    // Model origins are at the sill, with local +Z pointing to the street.
    // Reuse the matched elevation even when its cadastral index has changed.
    function fit(family, model, u, bottom, depth, ...scale) {
      blockSites.push({
        id,
        family,
        model,
        scale,
        x: x + dx * u - side * dy * depth,
        y: y + dy * u + side * dx * depth,
        z: base + bottom,
        yaw: angle + (side > 0 ? Math.PI : 0),
      });
    }
    const shop = build === express || build === expressSide;
    const openShop = frontage && shop;
    function windowBay(u, z, w, h, depth, panes, tint, display = false) {
      if (blockSites && (build === redHouse || (build === terrace && z > 5))) {
        fit(
          'windows',
          build === redHouse ? 'iron-1' : 'aluminium-2',
          u,
          z,
          depth + 0.26,
          w / 1.58,
          h / 1.4,
          0.52
        );
        return;
      }
      const recessed = openShop && display;
      if (!recessed) box(u, z, depth, w, h, 0.08, shadow);
      if (tint) {
        openings.push({
          recessed,
          width: w - 0.12,
          height: h - 0.12,
          tint,
          display,
          angle: angle + (side > 0 ? Math.PI : 0),
          position: [
            x + dx * u - side * dy * (depth + 0.07),
            base + z + h / 2,
            -y - dy * u - side * dx * (depth + 0.07),
          ],
        });
        for (const edge of [-1, 1]) {
          box(u + edge * (w / 2 - 0.035), z, depth + 0.09, 0.07, h, 0.1, steel);
          box(u, z + h / 2 + edge * (h / 2 - 0.035), depth + 0.09, w, 0.07, 0.1, steel);
        }
      } else {
        box(u, z + 0.06, depth + 0.05, w - 0.12, h - 0.12, 0.04, glass);
        // Overlap both the backing and the pane. An exposed polished
        // side wall on the old 50 mm jamb broke into dots in oblique views.
        for (const edge of [-1, 1]) {
          box(u + edge * (w / 2 - 0.0375), z, depth + 0.064, 0.075, h, 0.07, 0x303438, PROFILE);
        }
        box(u, z + h - 0.07, depth + 0.064, w - 0.15, 0.07, 0.07, 0x303438, PROFILE);
      }
      // A broad matte gasket covers the pane joint. A polished 45 mm
      // channel broke into bright dots as its side fell below one pixel.
      // Keep the face clear of the glass and inset from the outer frame.
      for (let i = 1; i < panes; i++)
        box(u - w / 2 + (w * i) / panes, z, depth + 0.082, 0.075, h, 0.028, 0x24282b, 0);
      box(u, z - 0.06, depth + 0.055, w + 0.08, 0.08, 0.22, ivory);
      if (!tint) box(u, z + 0.02, depth + 0.064, w - 0.15, 0.05, 0.07, 0x383c40, PROFILE);
    }
    function sign(text, z, depth, background, ink, u = length / 2, width = length, height = 0.86) {
      const logo = openShop && text === 'TaTa';
      (logo ? lettering : signs).push({
        text,
        background: logo ? 'transparent' : background,
        ink,
        width,
        height,
        angle: angle + (side > 0 ? Math.PI : 0),
        position: [x + dx * u - side * dy * depth, base + z, -y - dy * u - side * dx * depth],
      });
    }
    // Sidewalk height relative to the row base, 0.6 m out from the facade at u (default: midpoint).
    const threshold = (u = length / 2, depth = 0.6) =>
      ground.heightAt(x + dx * u - side * dy * depth, y + dy * u + side * dx * depth) - base;
    const firstBox = boxes.length;
    if (blockSites && build === apartments) {
      const bottom = threshold(length / 2, 0.64) - 0.04;
      fit(
        'apartments',
        'front-plaster',
        length / 2,
        bottom,
        0.64,
        length / 9.38,
        (13.28 - bottom) / 12.16,
        0.53
      );
    } else if (blockSites && build === riveraBrick) {
      // Seven residential floors sit above the retained PuntoColor shop.
      const sy = (25.49 - 3.76) / (7 * 2.92);
      riveraBrick(box, windowBay, length, sign, threshold, true);
      fit('apartments', 'front-brick', length / 2, 3.76 - 3.4 * sy, 1.3, length / 16.14, sy, 1);
    } else if (blockSites && build === redHouse) {
      redHouse(box, windowBay, length, sign, threshold, true);
      fit('balconies', 'iron', 2.5, 6.22, 0.45, 5 / 4.8, 1, 1.24);
    } else if (blockSites && build === balconyHouse) {
      balconyHouse(box, windowBay, length, sign, threshold, true);
      const u = length - 1.04;
      const bottom = threshold(u, 2.065) - 0.015;
      fit('entrances', 'bronze', u, bottom, 2.065, 1.8 / 2.4, (3.2 - bottom) / 3.6, 1);
    } else if (shop)
      build(box, windowBay, length, sign, threshold, { recessed: openShop, folded: foldedShop });
    else build(box, windowBay, length, sign, threshold);
    if (openShop && build === expressSide) {
      // Small red blade under the Rivera canopy, visible along the pavement.
      box(17.72, 2.32, 0.424, 0.084, 0.31, 0.49, tataRed, METAL);
      box(17.72, 2.58, 0.26, 0.056, 0.29, 0.06, steel, METAL);
      for (const signSide of [-1, 1]) {
        sign('TaTa', 2.476, 0.424, '#b30a21', '#ffffff', 17.72 + signSide * 0.044, 0.47, 0.305);
        const blade = lettering.at(-1);
        blade.angle = angle + (signSide * Math.PI) / 2;
        blade.background = '#bc0c24';
      }
      // Split the contact shadow, frame and drainage slot at the actual
      // door threshold. The only projection onto the walk is the sill.
      for (const [u, width] of [
        [1.8, 3.1],
        [5.05, 1.91],
      ]) {
        const level = threshold(u);
        box(u, level - 0.1, 0.108, width, 0.133, 0.29, 0x777977, METAL);
        box(u, level + 0.033, 0.192, width, 0.012, 0.04, 0x272a2d, METAL);
      }
      const litter = threshold(3.51, 0.4);
      box(3.51, litter, 0.41, 0.359, 0.734, 0.347, 0x333b3d, METAL);
      box(3.51, litter + 0.73, 0.41, 0.396, 0.091, 0.385, 0x4f5352, METAL);
      box(3.51, litter + 0.622, 0.593, 0.268, 0.089, 0.02, 0x171b1d, METAL);
    }
    if (block) {
      if (build === terrace || build === orangeCorner) {
        shopReturn(box, length, build === terrace);
        if (street) cornerDisplays(box, length, build === terrace);
      }
      if (build === muralHouse) upperGrilles(box);
      if (build === shops) neighboringShops(box, sign, length);
      if (street && (build === kiosk || build === butcher)) counterFront(box, length, build === kiosk);
      if (build === insetHouse) residentialBay(box, length);
      if (pharmacy) pharmacyEdge(box, length);
      if (build === diamantis) podiumReturns(box, length);
    }
    if (replace) {
      storefront.anchor = bayAnchor(x, y, dx, dy, base);
      const mid = (bay.left + bay.right) / 2;
      const span = bay.right - bay.left;
      // Backstop and masonry above the sign close the void under the retained slab.
      emitBox(mid, 0.8, storefront.room ? 0.31 : 2.035, span, 4.4, 0.12, 0x393733, PLASTER);
      emitBox(mid, 4.85, 2.51, span, 0.35, 1.15, 0x948d80, PLASTER);
      for (const end of [bay.left - 0.03, bay.right + 0.03])
        emitBox(end, 0.9, 2.56, 0.06, 4.3, 1.26, 0x504b45, METAL);
    }
    // Match projecting slabs to walls within this elevation only. Ignore
    // signs, vertical jambs, tilted pieces and detail behind the wall.
    const slabs = boxes.slice(firstBox).filter(([, , , , , w, h, d]) => w > 0.95 && h <= 0.36 && d >= 0.31);
    for (let k = firstBox; k < boxes.length; k++) {
      const item = boxes[k],
        [, , kind, left, baseY, width, height, , front] = item;
      if (width < 1.2 || height < 1.8 || (kind !== PLASTER && kind !== BRICK)) continue;
      let best = 0;
      for (const [, , , x, y, w, , , edge] of slabs) {
        const reach = edge - front;
        if (reach < 0.17 || y < baseY + 1.6 || y > baseY + height + 0.15) continue;
        const overlap = Math.min(left + width, x + w) - Math.max(left, x);
        const score = overlap * Math.min(1.4, reach);
        if (score > best) {
          item.shelter = [x + w * 0.5, w * 0.5, y, Math.min(1.4, reach)];
          best = score;
        }
      }
    }
    if (build === towerLobby && matches(id, ...point(123.6, -24.8), 75.7)) {
      details.push(...cornerBalconies(city.buildings[id], point, !!city.moreAccess, block));
    }
    if (id !== null) anchors.push(id);
  }
  const rivera = rows.find(([id, , , , , , build]) => id === null && build === expressSide);
  if (rivera) details.push(...gridoDisc(rivera, ground, night));
  // Painted murals are not lit at night: keep them out of the emissive sign mesh.
  const printed = new Set(['MURAL', 'CAT', 'HEATCABLE', 'damero']);
  const lit = signs.filter((p) => !printed.has(p.text)),
    murals = signs.filter((p) => printed.has(p.text));
  if (lit.length) details.push(shopSigns(lit, night));
  if (lettering.length) {
    const logo = shopSigns(lettering, night);
    logo.userData.surface = 'retail-logo';
    details.push(logo);
  }
  if (murals.length) {
    const m = shopSigns(murals, { value: 0 });
    m.name = 'Solano murals';
    m.material.userData.noLampLight = false;
    details.push(m);
  }
  if (openings.length) details.push(shopGlass(openings, night));
  const segments = riveraSegments(rows);
  const blockSegments = rows
    .filter((row) => blockName(row[0]) || coast.includes(row))
    .map((row) => row.slice(0, 5));
  const arrascaeta = coast.map((row) => row[0]);
  if (segments.some(([id, s]) => id === 597 && s === 196.32)) pavePassage(city);
  function batch(items, material, geometry) {
    const mesh = new Geo.Batch(geometry, material, items.length);
    items.forEach(([matrix, color], i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, new Geo.Pigment(color));
    });
    if (auditOwners)
      auditOwners.set(
        mesh,
        items.map(([matrix]) => auditOwners.get(matrix))
      );
    mesh.userData.solanoAnchors = anchors;
    mesh.userData.riveraSegments = segments;
    mesh.userData.blockSegments = blockSegments;
    mesh.userData.arrascaeta = arrascaeta;
    mesh.userData.streetFronts = replaced;
    mesh.castShadow = mesh.receiveShadow = true;
    details.push(mesh);
  }
  details.push(...joinery.meshes());
  if (profiles.length) {
    // Below one pixel at street distance. Keep these out of the block
    // reflection capture, where the original dark reveal already suffices.
    const aluminum = new Geo.Finish({ roughness: 0.82, metalness: 0.08 });
    aluminum.defines.USE_UV = '';

    batch(profiles, aluminum, Geo.box());
    const trim = details.at(-1);
    trim.name = 'Solano window profiles';
    trim.userData.instanceLOD = { near: true, distance: 78 };
  }
  if (columns.length) {
    const geo = Geo.cylinder(0.5, 0.5, 1, 20);
    // Wrap a two-metre concrete sample without stretching up the shaft.
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.88 * uv.getX(i), 2.66 * uv.getY(i));
    batch(
      columns,
      new Geo.Finish({
        map: loadTiled('gravel_concrete_diff'),
        roughness: 0.91,
      }),
      geo
    );
    details.at(-1).name = 'Farmashop columns';
  }
  // A grille is one instance. Keep the size of an individual upright
  // and the range after the horizontal rails, without adding vertex buffers.
  function ironwork(parts, start) {
    const geo = Geo.combine(parts);
    const { width, depth } = parts[start].parameters;
    const first = parts.slice(0, start).reduce((n, p) => n + p.attributes.position.count, 0);
    geo.userData.uprights = { first, width, depth };
    return geo;
  }
  if (rails.length) {
    const bars = [];
    for (let i = 0; i < 5; i++) bars.push(Geo.box(1, 0.03, 0.6).translate(0, 0.47 - i * 0.2, 0));
    for (let i = 0; i < 4; i++) bars.push(Geo.box(0.008, 1, 1).translate((i / 3 - 0.5) * 0.99, 0, 0));
    batch(rails, new Geo.Finish({ roughness: 0.46, metalness: 0.35 }), ironwork(bars, 5));
  }
  if (grilles.length) {
    // One reusable open grille. Scale the frame as a whole at each gate.
    const bars = [Geo.box(1, 0.072, 1).translate(0, 0.34, 0)];
    for (let i = 0; i < 24; i++) bars.push(Geo.box(0.006, 1, 0.64).translate((i + 0.5) / 24 - 0.5, 0, 0));
    batch(grilles, new Geo.Finish({ roughness: 0.46, metalness: 0.35 }), ironwork(bars, 1));
  }
  if (boxes.length) {
    const geo = Geo.box();
    const data = new Float32Array(boxes.length * 3);
    boxes.forEach((item, i) => data.set(item.slice(2, 5), i * 3));
    geo.setAttribute('finishData', new Geo.InstanceData(data, 3));
    const shelter = new Float32Array(boxes.length * 4);
    boxes.forEach(({ shelter: span }, i) => {
      if (span) shelter.set(span, i * 4);
    });
    geo.setAttribute('shelter', new Geo.Attribute(shelter, 4));
    const finish = exteriorMaterial();
    finish.defines = { ...finish.defines, STREET_SHELTER: 1 };

    batch(boxes, finish, geo);
  }
  if (panes.length) {
    // Share the simulator's sky environment. Recessed glass is darker near
    // the lintel and sill, where the opening admits less diffuse light.
    const geo = Geo.box();
    // Exposed balcony panes receive sky light all the way to the rail.
    const exposed = Float32Array.from(panes, ([, color]) => Number(color === railingGlass));
    geo.setAttribute('exposedGlass', new Geo.Attribute(exposed, 1));
    // Stable occupancy for upper-floor windows. Railings, ground-level
    // entrances, retail glass and the opaque backing never emit this light.
    const rooms = Float32Array.from(panes, ([m, color, bottom]) => {
      if (color !== glass || bottom < 2.7 || m.elements[5] < 0.72) return 0;
      const [x, y, z] = m.elements.slice(12, 15);
      const seed = Math.sin(x * 41.31 + y * 72.7 + z * 19.19) * 1436.28;
      const level = seed - Math.floor(seed);
      return level > 0.62 ? level : 0;
    });
    geo.setAttribute('roomLight', new Geo.Attribute(rooms, 1));
    const material = new Geo.Finish({
      roughness: 0.14,
      metalness: 0.32,
      envMapIntensity: 1.1,
    });

    batch(panes, material, geo);
  }
  return details;
}

function apartments(box, bay, w) {
  box(w / 2, 0, 0.08, w, 13.28, 0.18, concrete);
  box(w / 2, 0, 0.2, w - 0.46, 3, 0.1, shadow);
  bay(4.55, 0.05, 1.6, 2.55, 0.31, 2);
  for (const u of [0.15, 3.67, 5.48, w - 0.15]) box(u, 0, 0.69, 0.29, 13.18, 1.35, concrete);
  for (const u of [1.94, 7.35]) box(u, 0, 1.27, 3.52, 1.32, 0.16, concrete);
  for (let i = 0; i < 16; i++) box(0.42 + i * 0.21, 1.32, 1.26, 0.032, 1.68, 0.04, steel);
  for (const z of [3, 6.2, 9.4]) {
    box(w / 2, z, 0.67, w, 0.26, 1.36, concrete);
    for (const [u, width] of [
      [1.94, 3.26],
      [7.35, 3.44],
    ]) {
      box(u, z + 0.26, 0.2, width, 2.94, 0.09, shadow);
      bay(u, z + 0.27, width - 0.23, 2.44, 0.29, 3);
      // April 2026, Mapillary 1504604921073688. Only two balconies
      // have sliding glazing above the handrail.
      const enclosed = (z === 9.4 && u < w / 2) || (z === 6.2 && u > w / 2);
      box(u, z + 0.26, 1.32, width, 0.045, 0.06, steel);
      box(u, z + 1.24, 1.32, width, 0.055, 0.08, steel);
      for (const side of [-1, 1]) {
        const center = u + (side * width) / 4;
        box(center, z + 0.3, 1.29, width / 2 - 0.025, 0.94, 0.05, railingGlass);
        if (enclosed) box(center, z + 1.29, 1.29, width / 2 - 0.03, 1.85, 0.05, railingGlass);
      }
      if (enclosed) {
        box(u, z + 1.29, 1.32, 0.04, 1.86, 0.05, ivory);
        box(u, z + 3.14, 1.32, width, 0.06, 0.06, ivory);
      }
    }
  }
  for (const u of [3.86, 5.24]) box(u, 2.9, 1.34, 0.04, 9.94, 0.05, steel);
  box(w / 2, 13.26, 0.71, w + 0.1, 0.075, 1.46, steel);
  box(4.55, 2.9, 1.24, 1.48, 9.94, 0.17, shadow);
  for (let i = 0; i < 62; i++) box(4.55, 2.9 + 0.16 * i, 1.38, 1.5, 0.047, 0.17, 0xaaaaa6);
  box(w / 2, 12.6, 0.69, w, 0.68, 1.4, concrete);
}

function redHouse(box, bay, w, _sign, _threshold, modular = false) {
  box(w / 2, 4, 0.2, w, 5.95, 0.43, rust);
  box(2.52, 6.3, 0.44, 5, 3.52, 0.16, ivory);
  bay(2.7, 7.2, 2.95, 1.42, 0.56, 2);
  bay(6.93, 7.08, 2.41, 1.75, 0.48, 2);
  bay(6.93, 4.35, 2.41, 1.6, 0.48, 3);
  if (!modular) {
    box(2.5, 6, 0.91, 5, 0.22, 1.84, ivory);
    box(2.5, 6.2, 1.72, 5, 0.68, 0.15, rust);
    box(2.5, 6.88, 1.72, 5, 0.08, 0.19, ivory);
  }
  box(w / 2, 9.86, 0.8, w + 0.17, 0.16, 1.72, ivory);
  box(w / 2, 10, 1.62, w + 0.17, 0.11, 0.15, rust);
}

function bakery(box, bay, w, sign) {
  box(w / 2, 0, 0.09, w, 5.79, 0.2, 0xb39c7d);
  // Two narrow entrances flank the central display. The older lateral
  // confirms the brick jambs and the 2026 oblique view shows the shutter.
  const frame = 0xb3afa4;
  for (const u of [0.36, 1.94, w - 2.04, w - 0.36]) {
    box(u, -0.12, 0.31, 0.45, 3.17, 0.39, 0x864932, BRICK);
  }
  for (const u of [1.13, w - 1.19]) {
    bay(u, 0.07, 1.1, 2.38, 0.29, 1, 0xffd598);
    for (const edge of [-0.52, 0.52]) box(u + edge, 0.07, 0.4, 0.064, 2.4, 0.11, frame);
    box(u, 0.13, 0.42, 1.07, 0.22, 0.08, frame);
    box(u + 0.32, 0.9, 0.48, 0.032, 0.49, 0.062, steel);
    box(u, 2.47, 0.38, 1.16, 0.31, 0.1, shadow);
  }
  bay(w / 2, 0.25, w - 4.29, 2.22, 0.26, 3, 0xffd598, true);
  // Scalloped trim visible below the raised shutter.
  for (let i = 0; i < 72; i++) {
    const h = 0.093 + 0.05 * Math.cos((i * Math.PI) / 4);
    box(2.15 + ((w - 4.3) * (i + 0.5)) / 72, 2.36 - h, 0.45, (w - 4.3) / 72 + 0.001, h, 0.026, 0xc4ac8e);
  }
  box(w / 2, 0.07, 0.36, w - 4.27, 0.28, 0.29, 0x674e3a);
  for (const u of [2.19, w - 2.19]) box(u, 0.24, 0.43, 0.085, 2.21, 0.12, frame);
  box(w / 2, 0.99, 0.38, w - 4.36, 0.045, 0.04, frame);
  for (const u of [3.81, 5.54]) box(u, 0.28, 0.42, 0.055, 2.17, 0.08, frame);
  for (const h of [4.26, 5.52]) box(w / 2, h, 0.27, w, 0.12, 0.47, 0x8e5339);
  box(w / 2, 2.57, 0.4, w - 0.64, 0.08, 0.14, 0xe6d1a8);
  box(w / 2, 0.12, 0.4, w - 0.64, 0.13, 0.14, steel);
  box(w / 2, 2.86, 1.26, w, 0.25, 2.54, 0x705446);
  box(w / 2, 3.06, 2.39, w, 0.86, 0.27, 0xc5ac89);
  sign('Las Brisas', 3.49, 2.55, '#d6bf9a', '#8e293b');
  // Fabric rolls and bottom piping underneath the sign in the 2026 view.
  for (const u of [w * 0.25, w * 0.75]) {
    box(u, 2.55, 2.28, w * 0.5 - 0.06, 0.39, 0.12, 0xb9ac9a);
    box(u, 2.52, 2.3, w * 0.5 - 0.04, 0.045, 0.15, 0x8d7968);
  }
  for (let i = 0; i < 7; i++) box(w / 2, 2.36 + i * 0.073, 0.4, w - 0.24, 0.052, 0.08, steel);
}

function partyWall(box, bay, w) {
  box(w / 2, 0, 0.08, w + 0.05, 13.3, 0.2, 0xbdb6aa);
}

// On the east sidewalk u increases to the viewer's left.
function balconyHouse(box, bay, w, _sign, _threshold, modular = false) {
  box(w / 2, 0, 0.12, w, 9.46, 0.28, ivory);
  for (const z of [3.2, 6.24]) {
    // The lower floor of the LiDAR envelope extends almost to the rail.
    const lower = z < 6,
      back = lower ? 1.95 : 0.36,
      edge = lower ? 2.31 : 1.94;
    if (lower) box(w / 2, z, 1.66, w, 3.04, 0.53, 0xb5a990);
    for (const [u, width] of [
      [2.12, 2.25],
      [5.94, 2.76],
    ]) {
      bay(u, z + 0.28, width, 2.16, back, 3);
      const drop = lower ? (u < 3 ? 0.52 : 0.19) : u < 3 ? 1.95 : 1.23;
      box(u, z + 2.44 - drop, back + 0.12, width, drop, 0.07, 0xc0bcb0, SHUTTER);
    }
    box(w / 2, z, edge / 2, w, 0.24, edge + 0.12, 0xb6ad9d);
    for (const u of [w * 0.25, w * 0.75]) box(u, z + 0.23, edge, w / 2, 1.12, 0.055, shadow, GRILLE);
  }
  box(w / 2, 9.16, 0.94, w, 0.32, 1.92, 0xb6ad9d);
  for (const u of [0.2, w - 0.2]) box(u, 3.18, 0.88, 0.4, 6.28, 1.8, ivory);
  if (modular) {
    // Leave the recess open all the way to the inner door.
    box((w - 1.94) / 2, 0, 1.9, w - 1.94, 3.2, 0.17, 0x52483e);
    box(w - 0.07, 0, 1.9, 0.14, 3.2, 0.17, 0x52483e);
  } else box(w / 2, 0, 1.9, w, 3.2, 0.17, 0x52483e);
  bay(3.24, 0.12, 5.75, 2.31, 2.05, 4);
  if (!modular) bay(w - 1.04, 0.12, 1.45, 2.53, 2.05, 1);
  box(3.23, 2.47, 2.17, 6.04, 0.69, 0.25, 0x813d38);
  box(3.23, 2.42, 2.27, 6.08, 0.07, 0.32, 0x282622);
  box(3.24, 2.01, 2.18, 5.75, 0.11, 0.06, steel);
}

function ribbonHouse(box, bay, w) {
  box(w / 2, 0, 0.4, w, 6.96, 0.87, 0xd2ccc1);
  // The upper parapet is interrupted at the center, over the ground-floor split.
  for (const u of [w * 0.25, w * 0.75]) {
    bay(u, 4.07, w * 0.43, 2.04, 0.94, 5);
    box(u, 3.24, 1.25, w * 0.48, 0.17, 0.91, ivory);
    box(u, 3.41, 1.62, w * 0.48, 1.03, 0.17, 0xc8c4b9);
    box(u, 6.08, 1.27, w * 0.48, 0.14, 0.85, steel);
    box(u, 5.65, 1.06, w * 0.43, 0.063, 0.06, ivory);
  }
  box(w / 2, 3.32, 1.22, 0.52, 2.87, 0.88, ivory);
  bay(3.4, 0.1, 6.02, 2.52, 0.96, 5);
  box(3.4, 2.66, 1.39, 6.42, 0.62, 0.87, 0x694761);
  box(3.4, 2.77, 1.84, 4.12, 0.41, 0.035, ivory);
  box(3.4, 2.07, 1.1, 6.02, 0.09, 0.06, steel);
  bay(8.18, 0.1, 1.48, 2.53, 0.96, 1);
  bay(11.49, 1.04, 3.58, 1.43, 0.96, 3);
  box(11.49, 1.04, 1.13, 3.58, 1.43, 0.042, steel, GRILLE);
}

function deli(box, bay, w, sign) {
  sign('FIAMBRERÍA SAN PEDRO', 3.07, 1.4, '#655a46', '#fffae7', w * 0.44, w * 0.85, 0.76);
  box(w / 2, 0, 0.09, w, 4.03, 0.22, 0x555555);
  bay(w * 0.44, 0.07, w * 0.81, 2.53, 0.24, 4, 0xfff1bf, true);
  box(w - 0.71, 0, 0.28, 1.16, 2.55, 0.12, 0x513126);
  box(w * 0.44, 2.57, 0.66, w * 0.86, 0.12, 1.4, 0x1d483e);
  // Separate dark fabric valances over the two display sections.
  for (const u of [0.24, 0.65]) box(w * u, 2.26, 1.31, w * 0.395, 0.31, 0.08, 0x183737);
  box(w * 0.44, 2.67, 1.23, w * 0.86, 0.8, 0.26, 0x313536);
  for (const u of [w * 0.26, w * 0.47]) {
    box(u, 3.68, 0.8, 0.045, 0.045, 1.57, steel);
    box(u, 3.63, 1.55, 0.32, 0.12, 0.19, shadow);
  }
  box(w * 0.44, 2.65, 1.39, w * 0.86, 0.045, 0.035, 0x94daaa);
  box(w * 0.44, 3.45, 1.39, w * 0.86, 0.045, 0.035, 0xb4c3ec);
}

function bar(box, bay, w) {
  box(w / 2, 0, 0.1, w, 4.92, 0.25, 0x574c41);
  box(w / 2, 2.98, 0.56, w, 0.62, 1.16, 0x302822);
  bay(w / 2, 0.2, w - 0.6, 2.65, 0.28, 4);
  for (let i = 0; i < 10; i++) box(w / 2, 2 + i * 0.092, 0.43, w - 0.58, 0.078, 0.08, 0x464340);
}

function optical(box, bay, w, sign) {
  sign('ÓPTICA', 3.1, 1.01, '#282421', '#f3eee3', w / 2, w - 0.1, 0.55);
  box(w / 2, 0, 0.13, w, 5, 0.28, 0x47423d);
  bay(w / 2, 0.11, w - 0.51, 2.67, 0.32, 3);
  box(w / 2, 2.81, 0.49, w, 0.58, 0.99, 0x272421);
  box(w * 0.74, 3.38, 0.29, w * 0.36, 1.62, 0.32, ivory);
}

function opticalTower(box, bay, w) {
  box(w / 2, 0, 0.09, w, 5.82, 0.22, ivory);
  bay(w / 2, 0.12, w - 0.55, 2.52, 0.26, 2);
  box(w / 2, 2.72, 0.38, w, 0.48, 0.78, shadow);
  bay(w / 2, 3.42, 1.57, 1.93, 0.24, 1);
}

function courtyard(box, bay, w) {
  box(w / 2, 0, 0.14, w, 7.16, 0.32, 0xb8ac98);
  for (const [u, width] of [
    [2, 2.08],
    [6.21, 3.86],
  ]) {
    bay(u, 4.04, width, 2.1, 0.35, 2);
    bay(u, 0.22, width, 2.69, 0.35, 2);
  }
  box(w / 2, 3.83, 0.87, w, 0.2, 1.78, ivory);
  box(w / 2, 3.02, 1.58, w, 0.81, 0.21, 0x816346);
  box(w / 2, 6.85, 0.87, w, 0.31, 1.78, ivory);
  for (const u of [0.14, 3.69, w - 0.14]) box(u, 0, 1.5, 0.28, 6.85, 0.32, ivory);
  box(w / 2, 4.91, 1.62, w, 0.06, 0.07, steel);
  for (let i = 1; i < 28; i++) box((i * w) / 28, 4.03, 1.62, 0.024, 0.88, 0.03, steel);
}

function apartmentGate(box, bay, w) {
  for (const u of [0.12, 3.6, 5.18, w - 0.12]) box(u, -0.12, 0, 0.24, 2.73, 0.28, ivory);
  box(w / 2, 2.58, 0, w, 0.36, 0.29, ivory);
  box(4.39, 0, 0, 1.36, 2.58, 0.12, ivory);
  for (const [u, width] of [
    [1.86, 3.25],
    [7.14, w - 5.52],
  ]) {
    for (let i = 0; i < 11; i++) box(u, 0.04 + i * 0.19, 0, width, 0.18, 0.09, 0x54382c, TIMBER);
    box(u, 2.11, 0, width, 0.47, 0.045, steel, GRILLE);
  }
}

function courtyardGate(box, bay, w) {
  // The sliding leaves reach the pavement. The fixed boards start above stone.
  const split = 3.38;
  box((w + split) / 2, -0.25, 0, w - split, 1.2, 0.32, 0x926450, STONE);
  for (let i = 0; i < 13; i++) {
    const width = i < 5 ? split : w;
    box(width / 2, 0.06 + i * 0.18, 0, width, 0.169, 0.09, 0x84452e, TIMBER);
  }
  for (const [start, end] of [
    [0, split],
    [split, 5.66],
    [5.66, w],
  ]) {
    box((start + end) / 2, 2.39, 0, end - start, 0.22, 0.04, steel, GRILLE);
  }
  for (const u of [0.06, split / 2, split, 5.66, 7.48, w - 0.06]) {
    const bottom = u > split ? 0.95 : 0;
    box(u, bottom, 0.06, 0.09, 2.55 - bottom, 0.11, steel);
  }
}

function butcher(box, bay, w, sign) {
  sign('HURACÁN', 3.17, 1.39, '#71613e', '#ffefd0', w * 0.25, w * 0.49, 0.8);
  sign('ACTITUD', 3.17, 1.29, '#232323', '#f4e9db', w * 0.75, w * 0.5, 0.8);
  box(w / 2, 0, 0.12, w, 4.28, 0.27, 0x958575);
  bay(w * 0.25, 0.1, w * 0.46, 2.6, 0.31, 3, 0xffebc8, true);
  bay(w * 0.75, 0.1, w * 0.44, 2.6, 0.31, 1, 0xffbc6a);
  box(w * 0.25, 2.76, 0.67, w * 0.5, 0.82, 1.4, 0x746038);
  box(w * 0.75, 2.76, 0.59, w * 0.5, 0.82, 1.24, 0x282624);
  // Folded canopy below the black lettering, Mapillary 1861327531098149.
  for (let i = 0; i < 10; i++) {
    const t = i / 9;
    box(w * 0.75, 2.69 - 0.46 * t * t, 1.18 + 0.72 * t, w * 0.5, 0.12, 0.104, i < 5 ? 0x414246 : 0x2a2b2e);
  }
  box(w * 0.75, 2.15, 1.9, w * 0.5, 0.14, 0.06, 0x202123);
  // Black shop surround, wide display and narrow entry on the right.
  for (const u of [0.532, 0.818, 0.971]) box(w * u, 0.08, 0.47, 0.29, 2.6, 0.25, 0x222123);
  box(w * 0.675, 0.06, 0.47, w * 0.29, 0.22, 0.28, 0x252325);
  for (let i = 6; i < 10; i++)
    box(w * 0.75, 2.69 - 0.46 * (i / 9) ** 2, 1.24 + 0.08 * i, w * 0.5, 0.021, 0.035, 0x535458);
}

function hardware(box, bay, w) {
  box(w / 2, 2, 0.15, w, 6.88, 0.32, 0x726c62);
  for (const u of [1.78, 5.46]) bay(u, 6, 2.39, 1.67, 0.38, 2);
  box(w / 2, 5.4, 0.43, w, 0.24, 0.94, 0x48413c);
  box(w * 0.62, 1.8, 2.85, 4.15, 3.5, 0.39, 0x736758);
  bay(w * 0.62, 2, 3.95, 2.53, 3.12, 3);
  box(w * 0.62, 4.66, 3.23, 4.31, 0.67, 0.61, 0x263044);
}

function salon(box, bay, w, sign, threshold) {
  sign('OLAPLEX', 6.53, 0.71, '#deded9', '#333634', w / 2, w - 0.14, 1.17);
  box(w / 2, 1.6, 0.1, w, 5.62, 0.26, ivory);
  const sill = Math.max(1.79, Math.min(2.24, threshold() + 0.08));
  box(w / 2, sill - 0.26, 0.44, w - 0.34, 0.26, 0.86, 0x706d68);
  bay(w / 2, sill, w - 0.77, 4.17 - sill, 0.31, 3, 0xe0edff);
  for (const u of [0.3, w - 0.3]) box(u, 1.68, 0.46, 0.17, 2.52, 0.35, 0x333638);
  box(w / 2, 4.19, 0.88, w, 0.13, 1.78, steel);
  bay(w / 2, 4.5, w - 0.85, 1.33, 0.26, 4);
  box(w / 2, 5.9, 0.3, w, 1.3, 0.64, 0x343535);
  box(w / 2, 5.92, 0.65, w - 0.09, 1.25, 0.08, 0xd6d3c9);
}

function twinWindows(box, bay, w) {
  box(w / 2, 0, 0.46, w, 6.94, 1, ivory);
  for (const u of [w * 0.29, w * 0.71]) {
    bay(u, 3.59, w * 0.33, 2.39, 1.06, 2);
    bay(u, 0.64, w * 0.28, 1.91, 1.29, 1);
  }
  box(w / 2, 0, 1.08, w, 3.32, 0.26, 0xb7a457);
  bay(w / 2, 0.1, 0.93, 2.48, 1.31, 1);
  box(w / 2, 2.12, 1.42, 0.94, 0.085, 0.065, 0x847440);
  box(w / 2, 2.98, 1.3, w - 0.42, 0.18, 0.56, 0x8a7a49);
  box(w / 2, 3.28, 1.49, w - 0.32, 0.23, 1.16, ivory);
  box(w / 2, 3.51, 2, w - 0.45, 0.97, 0.05, steel, GRILLE);
  for (const u of [0.24, w - 0.24]) box(u, 4.32, 1.55, 0.04, 0.044, 0.91, steel);
}

function shutterHouse(box, bay, w) {
  box(w / 2, 0, 0.82, w, 7.11, 1.69, 0xd1c5ac);
  box(w / 2, 0, 1.68, w - 0.4, 3.2, 0.12, 0x74382b);
  bay(0.72, 0.06, 0.93, 2.68, 1.79, 1);
  box(w - 1.94, 0.08, 1.8, 2.46, 1.94, 0.11, 0x97673e);
  box(w / 2, 3.25, 2.15, w - 0.9, 0.22, 1.07, 0x928980);
  for (const u of [w * 0.29, w * 0.71]) {
    bay(u, 3.48, 2.36, 2.47, 1.79, 2);
    box(u, 3.51, 1.94, 2.28, 2.44, 0.07, 0xc8c4ba, SHUTTER);
  }
  for (const z of [3.88, 4.36]) box(w / 2, z, 2.62, w - 1, 0.054, 0.056, steel);
  for (const u of [0.53, w / 2, w - 0.53]) box(u, 3.47, 2.62, 0.06, 0.95, 0.06, steel);
}

function kiosk(box, bay, w) {
  box(w / 2, 0, 0.3, w, 3.27, 0.64, 0xb09b79);
  bay(w / 2, 0.09, w - 0.48, 2.43, 0.75, 4);
  box(w / 2, 2.57, 1, w, 0.66, 0.82, 0x564735);
  box(w / 2, 2.49, 1.04, w, 0.08, 1.34, 0xb39051);
}

function insetHouse(box, bay, w) {
  box(w / 2, 1.5, 0.58, w, 7.55, 1.22, 0xb2a89d);
  bay(w * 0.45, 6.07, 4.78, 1.99, 1.29, 2);
  box(w / 2, 5.67, 1.36, w, 0.19, 0.49, steel);
  bay(w / 2, 1.75, w - 0.85, 3.52, 1.34, 4);
}

function terrace(box, bay, w) {
  box(w / 2, 1.12, 0.15, w, 7.69, 0.37, 0xca7938);
  for (const u of [2.2, 6, 9.6]) bay(u, 5.8, 1.53, 1.96, 0.48, 2);
  bay(w / 2, 1.35, w - 0.57, 3.57, 2.97, 6);
  box(w / 2, 5.2, 1.67, w, 0.27, 3.35, ivory);
  for (const h of [5.62, 5.96, 6.31]) box(w / 2, h, 3.28, w, 0.045, 0.055, steel);
  for (let i = 0; i < 10; i++) box(((i + 0.5) * w) / 10, 5.45, 3.28, 0.05, 0.87, 0.055, steel);
  box(w / 2, 4.73, 3.13, w, 0.74, 0.54, 0x948d80);
}

function verdiCorner(box, bay, w) {
  box(w / 2, 0.45, 0.08, w, 7.51, 0.2, 0x7d7366);
  box(w / 2, 5.14, 0.44, w, 0.23, 0.92, 0x524841);
  for (const u of [w * 0.24, w * 0.75]) {
    bay(u, 5.59, 2.4, 1.8, 0.28, 2);
    bay(u, 2.36, 2.32, 2.31, 0.34, 3);
  }
  for (let i = 0; i < 34; i++) box(((i + 0.5) * w) / 34, 2, 1.17, 0.033, 2.49, 0.05, steel);
}

// Exterior units visible in the 2022 view of the Verdi corner. The
// casing and louvers use the same opaque batch as the rest of the street.
function condenser(box, u, z, d) {
  const shell = 0xc6c2b6;
  for (const x of [u - 0.27, u + 0.27]) box(x, z, d + 0.2, 0.056, 0.065, 0.52, steel, METAL);
  box(u, z + 0.06, d + 0.21, 0.81, 0.54, 0.39, shell, METAL);
  box(u - 0.087, z + 0.095, d + 0.412, 0.46, 0.46, 0.021, 0xbab8aa, METAL);
  for (let i = -5; i <= 5; i++) {
    const x = i * 0.041;
    const span = 2 * Math.sqrt(0.23 ** 2 - x * x);
    box(u - 0.087 + x, z + 0.325 - span / 2, d + 0.427, 0.028, span, 0.013, 0x434445, METAL);
  }
  box(u + 0.26, z + 0.138, d + 0.408, 0.126, 0.062, 0.015, 0x858580, METAL);
}

function verdiBands(box, bay, w) {
  // Verdi, Mapillary 1501799793668940. Looking from the crossing, the
  // recessed entrance is left of the pair of narrow basement windows.
  // Carry the corner through to the outside face of the perpendicular
  // wall, including the deeper plinth and each projecting floor band.
  box((w - 0.86) / 2, 0, 0.09, w + 0.86, 25.64, 0.21, 0xd3d2ca);
  box((w - 0.89) / 2, -0.16, 0.22, w + 0.89, 3.92, 0.36, 0x707477);
  for (const x of [8.3, 10.18]) condenser(box, x, 4.44, 0.48);
  condenser(box, 0.015, 7.54, 0.46);
  for (const x of [3.25, 4.05]) {
    box(x, 6.05, 0.21, 0.68, 0.31, 0.08, shadow);
    for (let k = 0; k < 3; k++) box(x, 6.07 + 0.093 * k, 0.27, 0.68, 0.018, 0.053, steel, METAL);
  }
  bay(w - 4.62, 0.08, 1.82, 2.67, 0.47, 2);
  box(w - 4.62, 2.77, 0.71, 2.14, 0.16, 0.96, 0x444448);
  for (const u of [w - 7.55, w - 11.83]) {
    bay(u, 0.71, 2.44, 0.54, 0.46, 2);
    box(u, 0.71, 0.6, 2.44, 0.54, 0.036, steel, GRILLE);
    bay(u, 2.41, 2.72, 1.05, 0.46, 3);
  }
  for (let j = 0; j < 7; j++) {
    const z = 3.76 + j * 3.1;
    box((w - 0.97) / 2, z, 0.43, w + 0.97, 0.68, 0.91, 0x93989e);
    for (const [u, width] of [
      [0.68, 2.97],
      [6.58, 2.95],
      [10.87, 4.81],
    ]) {
      bay(u, z + 0.74, width, 2.22, 0.36, 3);
      if (j === 0 && u < 2) {
        box(u, z + 0.78, 0.54, width - 0.1, 2.09, 0.08, 0xc4beb1, SHUTTER);
        for (const offset of [-0.54, 0.53]) box(u + offset, z + 0.74, 0.59, 0.045, 2.22, 0.045, ivory);
      } else box(u, z + 2.08, 0.48, width - 0.02, 0.055, 0.07, ivory);
    }
  }
}

// Asamblea, looking north. The 2025 captures show a single commercial
// storey behind high parapets on both corners. Heights are relative to each
// mesh base, up to a metre below the pavement on the bakery side.
const navy = 0x19283b,
  sand = 0xc7b495;
function carlotta(face) {
  return (box, bay, w, sign, threshold) => {
    const chamfer = face === 'door',
      along = face === 'solano';
    const start = along ? 4.4 : 0;
    const span = w - start,
      mid = start + span / 2;
    box(w / 2, -0.12, 0.015, w + 0.03, 5.49, 0.13, sand);
    box(w / 2, 4.61, 0.13, w + 0.14, 0.15, 0.29, ivory);
    box(w / 2, 4.77, 0.085, w + 0.09, 0.08, 0.23, sand);
    box(w / 2, 5.34, 0.1, w + 0.1, 0.11, 0.24, sand);
    if (chamfer) {
      box(mid, 4.8, 0.105, w, 0.9, 0.12, sand);
      box(mid, 5.65, 0.18, w + 0.18, 0.12, 0.28, ivory);
    } else {
      const count = along ? 5 : 3;
      for (let i = 0; i < count; i++) {
        const x = ((i + 0.5) * w) / count;
        box(x, 4.95, 0.096, 0.3, 0.3, 0.055, navy, 0, Math.PI / 4);
        box(x - w / count / 2, 4.84, 0.12, 0.12, 0.56, 0.16, sand);
      }
    }
    box(mid, 3.3, 0.135, span + 0.13, 0.98, 0.2, navy, METAL);
    if (chamfer) {
      sign('Carlotta', 3.79, 0.245, '#19283b', '#fff4da', mid, w - 0.06, 0.94);
      const g = threshold();
      bay(mid, g + 0.03, 1.63, 2.99 - g, 0.14, 1, 0xffc677, true);
      for (const x of [0.14, w - 0.14]) {
        box(x, g, 0.47, 0.37, 0.64, 0.37, steel);
        box(x, g + 0.64, 0.47, 0.32, 0.38, 0.32, 0x364932);
      }
    } else {
      // Small gold emblems along each return. Fine print is illegible.
      for (let i = 0; i < 4; i++) {
        const x = start + (span * (i + 0.5)) / 4;
        box(x, 3.78, 0.25, 0.21, 0.21, 0.04, 0xe2b969, 0, Math.PI / 4);
        box(x, 3.56, 0.25, 0.59, 0.034, 0.04, ivory);
      }
      const x = along ? w - 2.39 : 2.37;
      bay(x, threshold(x) + 0.55, 3.52, 2.49 - threshold(x), 0.14, 2, 0xffdfa9, true);
      if (along) {
        box(x, 2.98, 0.39, 3.79, 0.14, 0.64, 0x344c83);
        box(x, 2.83, 0.68, 3.79, 0.2, 0.065, 0x344c83);
        box(start / 2, 0.03, 0.12, start, 4.49, 0.11, navy);
        bay(1.81, 1.5, 1.46, 2.44, 0.22, 2);
        box(3.62, 0.85, 0.215, 1.03, 2.52, 0.12, steel, SHUTTER);
      }
    }
  };
}

function assemblyCorner(face) {
  return (box, bay, w) => {
    // Smooth the sawtooth LiDAR wall within its observed outer envelope.
    const door = face === 'door',
      along = face === 'solano';
    const depth = along ? 0.88 : door ? 0.12 : 0.34;
    const charcoal = 0x25252b;
    const band = (z, h, c, finish, offset = 0) =>
      box(w / 2, z, (depth + offset - 0.34) / 2, w + 0.09, h, depth + offset + 0.34, c, finish);
    band(-0.18, 1.18, charcoal);
    band(1, 2.17, 0xe1cf9f);
    band(3.17, 0.92, 0x5c372a, BRICK);
    band(4.09, 1.26, charcoal);
    band(4.87, 0.09, steel, METAL, 0.06);
    if (door) {
      box(w / 2, 0.05, depth + 0.05, 1.57, 2.81, 0.07, charcoal, SHUTTER);
      box(w / 2, 3.56, depth + 0.04, 0.48, 0.48, 0.05, ivory, 0, Math.PI / 4);
      return;
    }
    for (const x of along ? [w * 0.26, w * 0.67] : [w - 5.7, w - 2.05]) {
      box(x, 0.99, depth + 0.05, 1.45, 1.89, 0.08, charcoal, SHUTTER);
      box(x, 0.92, depth + 0.09, 1.55, 0.075, 0.22, steel);
    }
    if (!along) box(w - 3.87, 2.99, depth + 0.39, 6.92, 0.17, 0.83, navy);
  };
}

function magentaFront(box, bay, w, sign, threshold) {
  const dark = 0x393336,
    pink = 0xb61d56;
  box(w / 2, -0.3, 0.14, w, 1.29, 1.86, dark);
  box(w / 2, 0.99, 0.14, w, 4.89, 1.86, pink);
  for (const x of [0.13, w - 0.13]) box(x, -0.1, 1.09, 0.25, 6.07, 0.13, ivory);
  box(w / 2, 4.99, 1.12, w - 0.46, 0.1, 0.12, pink);
  for (const f of [0.24, 0.5, 0.76]) box(w * f, 5.31, 1.09, 1.12, 0.59, 0.1, dark);
  bay(1.57, 1.19, 1.57, 2.29, 1.13, 2);
  const g = threshold(3.62);
  bay(3.62, g, 1.43, 3.45 - g, 1.13, 1);
  box(w - 2.41, 0.06, 1.13, 3.64, 3.07, 0.14, dark, SHUTTER);
  box(w - 2.41, 3.13, 1.18, 3.7, 0.75, 0.17, ivory);
}

function brickHall(box, bay, w) {
  box(w / 2, 0, 0.42, w, 13.75, 1, 0x873e2f, BRICK);
  box(w / 2, 1.03, 1, w, 0.55, 0.24, ivory);
  for (const u of [w * 0.24, w * 0.76]) bay(u, 1.79, w * 0.45, 3.08, 1.06, 5);
  for (const z of [3.1, 4.89, 10.74]) box(w / 2, z, 1.22, w, 0.082, 0.11, ivory);
}

function brickEntrance(box, bay, w) {
  box(w / 2, 0, 0.31, w, 13.74, 0.72, 0x803d2f, BRICK);
  for (const u of [w * 0.16, w * 0.84]) {
    box(u, 0.04, 0.77, 4.6, 9.72, 0.21, 0xbca58a);
    for (const z of [0.26, 4.22, 7.67]) bay(u, z, 4.36, 2.86, 0.94, 3);
  }
  const mid = w / 2;
  box(mid, 0, 0.84, 5.64, 6.01, 0.38, 0xc5b59e);
  bay(mid, 0.12, 3.29, 4.56, 1.15, 2);
  for (const h of [4.82, 5.78, 6.12]) box(mid, h, 1.13, 6, 0.17, 0.78, ivory);
}

function riveraBrick(box, bay, w, sign, _threshold, shopOnly = false) {
  // Rivera, October 2026. The fascia and the narrow horizontal balcony
  // rails are visible in 1493956002566764 and 2261184518145316.
  box(w / 2, 0, 0.6, w, shopOnly ? 3.76 : 25.49, 1.28, 0x98513f, BRICK);
  bay(w / 2, 0.13, w - 1, 2.64, 1.41, 7);
  box(w / 2, 2.22, 1.55, w - 1, 0.1, 0.06, steel);
  box(w / 2, 2.79, 1.84, w - 0.26, 0.91, 1.24, 0x18263d);
  sign('PuntoColor', 3.24, 2.48, '#1d3052', '#f3f3ee', w / 2, w - 0.3, 0.88);
  if (shopOnly) return;
  for (let j = 0; j < 7; j++) {
    const z = 3.76 + j * 3.06;
    for (const u of [w * 0.27, w * 0.73]) {
      box(u, z, 1.31, 5.63, 3, 0.19, 0xc8bead);
      bay(u, z + 0.48, 5.21, 2.26, 1.6, 1);
      box(u, z + 0.32, 1.92, 5.67, 0.16, 1.22, 0x78746f);
      box(u, z + 0.48, 2.49, 5.61, 1.01, 0.06, steel, RAIL);
      box(u, z + 0.48, 1.77, 1.1, 2.26, 0.14, 0x606364, SHUTTER);
      if (j < 3) {
        for (const side of [-1, 1]) {
          const drop = j === 0 ? 1.42 : 2.19;
          box(u + side * 1.56, z + 2.74 - drop, 1.74, 1.99, drop, 0.055, 0xcac7bc, SHUTTER);
        }
      }
    }
  }
}

function orangeCorner(box, bay, w, sign) {
  box(w / 2, -0.6, 0.18, w, 9.37, 0.45, 0xc77937);
  box(w / 2, -0.6, 0.32, w, 1.93, 0.53, 0x685c51);
  bay(w / 2, 1.31, w - 0.35, 3.4, 0.54, 4);
  bay(w / 2, 5.78, 2.28, 2.05, 0.55, 2);
  box(w / 2, 4.69, 1.02, w, 0.88, 2.1, 0xaea89d);
  sign('laika', 5.13, 2.09, '#bcb6a9', '#423f40');
  for (const z of [5.77, 6.13, 6.52]) box(w / 2, z, 1.96, w, 0.043, 0.06, ivory);
  for (let i = 0; i < 6; i++) box(((i + 0.5) * w) / 6, 5.51, 1.96, 0.04, 1, 0.05, ivory);
}

function iceCream(box, bay, w, sign) {
  box(w / 2, 0, 0.08, w, 7.16, 0.21, ivory);
  for (const u of [1.89, 5.88, 10.56]) {
    bay(u, 4.45, 1.86, 1.63, 0.31, 2);
    box(u, 4.66, 0.45, 1.78, 1.42, 0.07, 0xb2afa7);
  }
  bay(w / 2, 0.17, w - 0.9, 2.73, 0.3, 6);
  box(w / 2, 2.94, 0.73, w, 0.91, 1.51, 0x25241f);
  sign('Bocatti', 3.39, 1.51, '#25241f', '#f5efe3');
  box(w / 2, 6.89, 0.3, w, 0.18, 0.66, ivory);
}

function greyBlock(box, bay, w) {
  box(w / 2, 0, 0.57, w, 8.36, 1.21, 0x736f67);
  for (let j = 0; j < 5; j++) {
    const u = ((j + 0.5) * w) / 5;
    bay(u, 4.91, 2.68, 1.84, 1.31, 3);
    bay(u, 0.91, 2.36, 2.55, 1.3, 3);
    for (let k = -5; k <= 5; k++) box(u + 0.2 * k, 0.91, 1.54, 0.035, 2.56, 0.06, steel);
  }
  box(w / 2, 4.08, 1.44, w, 0.28, 0.66, 0x454340);
}

function pairedFlats(box, bay, w) {
  box(w / 2, 0, 0.62, w, 10.68, 1.35, 0xa6947d);
  for (let i = 0; i < 3; i++) {
    const z = 1.1 + 3.12 * i;
    bay(w * 0.3, z, 3.67, 2.43, 1.44, 3);
    bay(w * 0.8, z, 2.66, 2.43, 1.44, 2);
    box(w * 0.31, z - 0.21, 1.96, w * 0.61, 0.21, 1.43, ivory);
    box(w * 0.31, z + 0.93, 2.62, w * 0.61, 0.057, 0.08, steel);
    for (let k = 0; k < 17; k++) box(((k + 0.5) * w * 0.61) / 17, z, 2.62, 0.035, 0.94, 0.045, steel);
  }
}

function redBay(box, bay, w) {
  box(w / 2, 0, 0.14, w, 7.15, 0.34, 0x88847e);
  box(w / 2, 3.36, 0.58, w, 3.77, 1.24, rust);
  for (const u of [w * 0.25, w * 0.75]) {
    bay(u, 4.27, 2.88, 1.84, 1.35, 2);
    bay(u, 0.18, 3.41, 2.86, 0.41, 3);
  }
}

function parkHouse(box, bay, w) {
  box(w / 2, 0, 0.44, w, 7.97, 0.94, 0xaf9e8c);
  bay(w / 2, 4.27, w - 0.64, 2.37, 1.03, 4);
  box(w / 2, 3.87, 1.43, w, 0.28, 1.39, ivory);
  bay(w / 2, 0.26, w - 0.83, 2.93, 1.08, 4);
  for (let i = 0; i < 26; i++) box(((i + 0.5) * w) / 26, 4.13, 2.08, 0.033, 0.96, 0.04, steel);
  box(w / 2, 5.09, 2.08, w, 0.06, 0.07, steel);
}

function seafront(box, bay, w) {
  box(w / 2, 0, 0.21, w, 16.88, 0.47, 0xdacbb4);
  for (let j = 0; j < 5; j++) {
    const z = 0.63 + j * 3.26;
    for (let i = 0; i < 7; i++) bay(((i + 0.5) * w) / 7, z, 2.52, 1.78, 0.56, 2);
    if (j < 2) continue;
    box(w * 0.7, z - 0.42, 1.13, w * 0.58, 0.28, 2.33, ivory);
    box(w * 0.7, z + 0.66, 2.24, w * 0.58, 0.1, 0.09, ivory);
    for (let k = 0; k < 56; k++)
      box(w * (0.41 + (0.58 * (k + 0.5)) / 56), z - 0.18, 2.24, 0.062, 0.89, 0.067, ivory);
  }
}

// Round Grido sign on a short arm at the corner end of the Rivera facade, faces along the street.
function gridoDisc(row) {
  const [, s, t, end, offset, , , side, , base] = row;
  const [x0, y0] = point(s, t),
    [x1, y1] = point(end, offset);
  const w = Math.hypot(x1 - x0, y1 - y0),
    dx = (x1 - x0) / w,
    dy = (y1 - y0) / w;
  const u = 0.3,
    out = 0.62; // end of the Grido band, away from the corner
  const x = x0 + dx * u - side * dy * out,
    y = y0 + dy * u + side * dx * out;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  // Grido roundel: blue disc, white lowercase "g" with a red drop, thin light rim.
  g.fillStyle = '#d9dde2';
  g.beginPath();
  g.arc(128, 128, 127, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#1446c8';
  g.beginPath();
  g.arc(128, 128, 118, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.font = 'bold 190px sans-serif';
  g.textAlign = 'center';
  g.fillText('g', 134, 160);
  g.fillStyle = '#e4232e';
  g.beginPath();
  g.ellipse(108, 196, 15, 10, -0.5, 0, Math.PI * 2);
  g.fill();
  const map = new Geo.Raster(canvas);
  map.colorSpace = Geo.srgb;
  const face = new Geo.Finish({ map, roughness: 0.4 });

  const rim = new Geo.Finish({ color: 0xe8e8e8, roughness: 0.5 });
  // Two lettered faces (one per direction of travel) on a thin white rim; plane normals run along the facade.
  const theta = Math.atan2(dx, -dy);
  const faces = [0, Math.PI].map((turn) => {
    const c = Geo.disc(0.42, 40);
    c.translate(0, 0, 0.051);
    c.rotateY(theta + turn);
    return c;
  });
  const ring = Geo.cylinder(0.42, 0.42, 0.1, 40, 1, true);
  ring.rotateX(Math.PI / 2);
  ring.rotateY(theta);
  const disc = new Geo.Part(
    Geo.combine(
      [...faces, ring].map((q) => q.toNonIndexed()),
      true
    ),
    [face, face, rim]
  );
  disc.position.set(x, base + 4.02, -y);
  disc.name = 'Grido disc';
  // Bracket from the fascia to the top of the disc.
  const armGeo = Geo.box(out + 0.1, 0.06, 0.06);
  armGeo.translate(-(out + 0.1) / 2, 0, 0);
  armGeo.rotateY(Math.atan2(side * dx, -side * dy));
  const arm = new Geo.Part(armGeo, new Geo.Finish({ color: 0x2b2b2e, roughness: 0.6, metalness: 0.4 }));
  arm.position.set(x, base + 4.02, -y);
  arm.name = 'Grido arm';
  disc.castShadow = arm.castShadow = true;
  return [disc, arm];
}

// Approximate retail envelope from the orthophoto, independent of the IM mesh.
function shops(box, bay, w) {
  box(w / 2, -0.85, -9, w, 5.25, 18, 0x897460);
  for (const u of [w * 0.25, w * 0.75]) bay(u, 0.02, w * 0.44, 2.86, 0.24, 3);
  box(w * 0.25, 2.88, 0.72, w * 0.5, 0.83, 1.51, 0x423931);
  box(w * 0.75, 2.88, 0.72, w * 0.5, 0.83, 1.51, 0x903636);
}

// TaTa express, Solano Lopez 1457 / Rivera 4247 (Street View, March 2025): white walls on a dark
// grey plinth, a grey canopy fascia with the TaTa wordmark and red/black "express" boxes, and a tall
// ribbed metal parapet above. Openings are [start, end, kind] in metres along the wall.
const tataWhite = 0xe8e6e1,
  tataPlinth = 0x50565c,
  tataFascia = 0x8e9398;
const tataParapet = 0x737b83,
  tataRib = 0x4d545c,
  tataRed = 0xc8102e;
function tataFront(box, bay, w, sign, threshold, openings, corner, start, { recessed, folded }) {
  const wrap = corner ? 0.72 : 0; // fascia and parapet turn the corner at u = w
  const sill = 0.42;
  // Plinth follows the sloping sidewalk: one piece per metre, from just below grade to the sill.
  for (let u = start; u < w - 0.01; u += 1) {
    const step = Math.min(1, w - u),
      g = Math.min(0, threshold(u + step / 2)) - 0.25;
    const door = recessed && openings.find(([, , kind]) => kind === 'door');
    if (door && u < door[1] && u + step > door[0]) {
      if (u < door[0]) box((u + door[0]) / 2, g, 0.04, door[0] - u, sill - g, 0.1, tataPlinth);
      if (u + step > door[1])
        box((u + step + door[1]) / 2, g, 0.04, u + step - door[1], sill - g, 0.1, tataPlinth);
    } else box(u + step / 2, g, 0.04, step, sill - g, 0.1, tataPlinth);
  }
  let last = start;
  for (const [u0, u1, kind] of openings) {
    if (u0 - last > 0.05) box((last + u0) / 2, sill, 0.04, u0 - last, 2.48, 0.1, tataWhite);
    if (kind === 'door') {
      const g = threshold((u0 + u1) / 2);
      bay((u0 + u1) / 2, g + 0.02, u1 - u0 - 0.3, 2.88 - g, 0.02, 2, 0xfff4e2, true);
      box(u0 + 0.08, g, 0.1, 0.16, 2.9 - g, 0.2, tataRed);
      box(u1 - 0.08, g, 0.1, 0.16, 2.9 - g, 0.2, tataRed);
      box((u0 + u1) / 2, 2.78, 0.1, u1 - u0, 0.14, 0.2, tataRed);
    } else {
      bay(
        (u0 + u1) / 2,
        sill + 0.02,
        u1 - u0,
        2.42,
        0.01,
        kind === 'narrow' ? 1 : 2,
        0xfff4e2,
        kind !== 'narrow'
      );
      if (kind === 'narrow') box((u0 + u1) / 2, sill + 0.05, -0.02, u1 - u0 - 0.1, 2.36, 0.04, 0xbfc9c4); // frosted
    }
    last = u1;
  }
  if (w - last > 0.05) box((last + w) / 2, sill, 0.04, w - last, 2.48, 0.1, tataWhite);
  // Canopy fascia with a light soffit, then the ribbed parapet set just behind its face.
  const span = w + wrap - start,
    mid = (start + w + wrap) / 2;
  box(mid, 2.9, 0.36, span, 0.86, 0.72, tataFascia);
  box(mid, 2.86, 0.36, span, 0.05, 0.7, 0xd8d8d4);
  // A folded edge and recessed joints break up the long fascia. Keep
  // the underside flush to the wall and the overhang clear of the doors.
  box(mid, 2.9, 0.72, span, 0.035, 0.042, 0x62656a, METAL);
  box(mid, 3.74, 0.71, span, 0.032, 0.046, 0xb6b7b5, METAL);
  box(mid, 3.76, 0.08, span, 2.05, 0.14, tataParapet, METAL);
  box(mid, 5.8, 0.1, span, 0.055, 0.24, 0x8a8e90, METAL);
  if (!recessed)
    for (let u = start + 0.86; u < w; u += 1.85) {
      box(u, 2.835, 0.48, 0.196, 0.029, 0.196, 0x6c6b69, METAL);
      box(u, 2.83, 0.48, 0.145, 0.013, 0.145, 0xfffaeb);
    }
  if (!recessed && !folded)
    for (let u = start + 0.12; u < w + wrap; u += 0.28) box(u, 3.76, 0.17, 0.07, 2.05, 0.06, tataRib, METAL);
  // "24 HS" cards hang inside the first window of each kind that carries one.
  for (const [u0, u1, , card] of openings)
    if (card) sign('24 HS', sill + 1.45, 0.13, '#1b1b1d', '#ffffff', (u0 + u1) / 2, 0.5, 0.56);
}

function expressPanel(box, sign, x, width) {
  // The red and black light box stands proud of the grey cladding.
  box(x, 3.03, 0.785, width + 0.026, 0.6, 0.148, 0x222224, METAL);
  box(x - width * 0.35, 3.032, 0.786, width * 0.3, 0.596, 0.152, tataRed, METAL);
  sign('TaTa express', 3.33, 0.868, '#1b1b1d', '#ffffff', x, width, 0.58);
}

function express(box, bay, w, sign, threshold, options = {}) {
  const { recessed } = options;
  if (recessed) {
    // Keep the original cap, opposite wall and party wall. Both shop
    // faces need clear space behind the windows for the display rooms.
    box(w / 2, 2.9, -9.1, w, 1.9, 18, tataWhite);
    box(0.06, -0.85, -9.1, 0.12, 3.75, 18, tataWhite);
    box(w / 2, -0.85, -18.04, w, 3.75, 0.12, tataWhite);
  } else box(w / 2, -0.85, -9.1, w, 5.65, 18, tataWhite);
  tataFront(
    box,
    bay,
    w,
    sign,
    threshold,
    [
      [0.55, 2.05, 'narrow', true],
      [2.6, 5.3, 'window'],
      [5.85, 7.55, 'window'],
      [8.1, 9.45, 'window'],
    ],
    true,
    0,
    options
  );
  expressPanel(box, sign, 1.75, 2.3);
  sign('TaTa', 3.33, recessed ? 0.78 : 0.73, '#8e9398', '#ffffff', w - 3.4, 2.7, 0.8);
}

function expressSide(box, bay, w, sign, threshold, options = {}) {
  const { recessed } = options;
  // From the Grido end (u = 0) to the Solano corner (u = w).
  const g = threshold(1.8);
  if (recessed) {
    for (const u of [0.125, 3.475]) box(u, g - 0.35, 0.02, 0.25, 3.25 - g, 0.1, 0xeeeeee);
    box(1.8, 2.8, 0.02, 3.1, 0.1, 0.1, 0xeeeeee);
  } else box(1.8, g - 0.35, 0.02, 3.6, 3.25 - g, 0.1, 0xeeeeee); // Grido: white frame
  bay(1.8, g + 0.1, 3.1, 2.7 - g, 0.04, 3, 0xfff6ea, true);
  box(1.8, 2.9, 0.4, 3.7, 0.78, 0.8, 0x1446c8); // blue band
  sign('Grido', 3.29, 0.81, '#1446c8', '#ffffff', 2.0, 2.4, 0.66);
  tataFront(
    box,
    bay,
    w,
    sign,
    threshold,
    [
      [3.95, 6.15, 'door'],
      [6.7, 8.0, 'narrow', true],
      [8.55, 11.3, 'window'],
      [11.85, 14.6, 'window'],
      [15.15, 17.45, 'window'],
    ],
    true,
    3.6,
    options
  );
  expressPanel(box, sign, 5.05, 2.4);
  sign('TaTa', 3.33, recessed ? 0.78 : 0.73, '#8e9398', '#ffffff', 12.4, 3.0, 0.8);
}

function muralHouse(box, bay, w, sign, threshold) {
  box(w / 2, -1, -3.2, w, 7.4, 6.4, 0xe4e2dc); // body, 6.4 m deep
  for (let u = 0; u < w; u += 1) {
    // green skirting on the sloping sidewalk
    const step = Math.min(1, w - u),
      g = threshold(u + step / 2) - 0.3;
    box(u + step / 2, g, 0.03, step, Math.max(0.1, threshold(u + step / 2) + 0.38) - g, 0.08, 0x2f6b3a);
  }
  sign('MURAL', 1.5, 0.075, '#e8743b', '#ffffff', w / 2 - 0.3, w - 1.2, 2.2);
  box(w / 2, 2.9, 0.05, w, 0.14, 0.12, 0xf0efea); // string course
  // Upper floor: tall windows behind black bar grilles.
  for (const u of [2.3, 5.9, 9.5, 13.1]) {
    box(u, 3.35, 0.02, 2.4, 2.3, 0.08, 0x2b2d30);
    for (let k = -1.1; k <= 1.11; k += 0.2) box(u + k, 3.35, 0.12, 0.03, 2.3, 0.03, 0x111214);
    box(u, 4.45, 0.12, 2.4, 0.03, 0.03, 0x111214);
  }
  box(w / 2, 6.0, 0.08, w, 0.4, 0.2, 0xf0efea); // parapet cap
}

// Farmashop at the foot of the curved-balcony tower: navy band with the yellow cross, white
// panels with the "24 horas" disc, raw concrete columns (Street View, March 2025).
const ROUND = Symbol('column'),
  PROFILE = Symbol('window profile');
const farmaNavy = 0x1f2e8c,
  farmaColumn = 0xfffef9;
function farmaFront(box, bay, w, sign, panels, columns) {
  box(w / 2, -0.85, 0.13, w + 0.08, 5.42, 0.43, 0x242429);
  bay(w / 2, 0.1, w - 0.22, 3.02, 0.51, Math.max(2, Math.round(w / 1.4)), 0xf6f8ff, true);
  for (const [u, pw, card] of panels) {
    box(u, 0.1, 0.64, pw, 2.52, 0.06, 0xf3f3f1);
    if (card) sign('24 HORAS', 1.37, 0.69, '#f3f3f1', '#2a3aa0', u, 1.18, 1.18);
  }
  box(w / 2, 3.12, 0.69, w + 0.32, 0.72, 1.38, farmaNavy);
  box(w / 2, 3.84, 0.56, w + 0.2, 0.74, 1.12, 0x202326); // dark slab edge above the band
  for (const u of columns) box(u, -0.75, 1.58, 0.56, 5.32, 0.56, farmaColumn, ROUND);
  return (u) => sign('farmashop', 3.48, 1.4, '#1f2e8c', '#ffffff', u, Math.min(4.3, w * 0.76), 0.68);
}

function towerLobby(box, bay, w, sign) {
  // The last curved bay already carries the corner column. The next
  // column sits below the return on the straight section (1418194913855844).
  const label = farmaFront(
    box,
    bay,
    w,
    sign,
    [
      [1.4, 1.6, true],
      [w * 0.52, 1.2, false],
    ],
    [w * 0.24, w * 0.62, w - 0.32]
  );
  label(w * 0.406);
  label(w * 0.81);
}

function pharmacyWing(box, bay, w, sign) {
  const label = farmaFront(box, bay, w, sign, [[w * 0.3, 1.3, true]], [0.24]);
  label(w * 0.49);
}

function towerCorner(box, bay, w, sign) {
  const label = farmaFront(box, bay, w, sign, [[w * 0.3, 1.3, false]], [w - 0.25]);
  if (w > 5.6) label(w * 0.5);
}

// Solano south of Verdi. Dimensions inside each bay are visual estimates.
function grille(box, u, z, depth, width, height, spacing = 0.16) {
  const count = Math.ceil(width / spacing);
  for (let i = 0; i <= count; i++) {
    box(u - width / 2 + (i * width) / count, z, depth, 0.027, height, 0.035, steel);
  }
  for (const y of [z + 0.08, z + height - 0.08]) box(u, y, depth, width, 0.038, 0.045, steel);
}

function shutterSlats(box, u, z, depth, width, height, color) {
  const count = Math.ceil(height / 0.09),
    pitch = height / count;
  box(u, z, depth, width, height, 0.04, shadow);
  for (let i = 0; i < count; i++) box(u, z + i * pitch, depth + 0.035, width, pitch * 0.91, 0.04, color);
}

function hedgeHouse(box, bay, w) {
  box(w / 2, -0.2, 0.09, w, 4.6, 0.21, 0xd5cbb3);
  box(w * 0.77, 0.24, 0.27, w * 0.46, 3.96, 0.32, 0x914730, BRICK);
  box(w / 2, 3.78, 0.75, w + 0.1, 0.2, 1.56, ivory);
  box(w * 0.78, 4.12, 0.36, w * 0.45, 0.22, 0.64, ivory);
  for (const u of [0.92, 2.58, 4.98]) {
    const width = u > 4 ? 1.67 : 1.36;
    bay(u, 1.19, width, 1.74, 0.5, 2);
    shutterSlats(box, u, 2.52, 0.63, width, 0.4, 0xbab6b0);
    grille(box, u, 1.12, 0.71, width, 1.86);
  }
  box(3.57, 0.35, 0.49, 0.87, 2.64, 0.16, 0xd4beab);
  box(3.08, 2.38, 0.62, 0.11, 0.29, 0.15, steel);
  box(3.08, 2.43, 0.7, 0.078, 0.17, 0.02, ivory);
  box(w * 0.27, 4, 0.34, w * 0.54, 0.19, 0.66, ivory);
  box(3.57, 1.51, 0.59, 0.12, 0.05, 0.09, steel);
}

function garageHouse(box, bay, w) {
  box(w / 2, -0.16, 0.11, w, 4.91, 0.26, ivory);
  box(w / 2, 0, 0.28, w, 3.05, 0.2, 0x987158);
  box(w / 2, 3.05, 0.5, w, 0.21, 1.07, ivory);
  box(w / 2, 4.49, 0.35, w, 0.16, 0.81, rust);
  for (let i = 0; i < 34; i++) box(((i + 0.5) * w) / 34, 4.46, 0.77, 0.145, 0.11, 0.21, 0x844734);
  for (const u of [0.23, 3.08, 4.06]) box(u, 0.19, 0.45, 0.14, 2.78, 0.13, 0xaf876c);
  bay(1.64, 1.05, 2.63, 1.82, 0.47, 3);
  shutterSlats(box, 1.64, 1.08, 0.61, 2.58, 1.75, 0xb4a8a0);
  box(3.57, 0.39, 0.5, 0.87, 2.46, 0.19, ivory);
  shutterSlats(box, 5.3, 0.24, 0.56, 2.18, 2.46, 0xafa99f);
  bay(5.4, 3.39, 1.92, 0.87, 0.39, 3);
  grille(box, 1.64, 1.03, 0.72, 2.65, 1.87);
}

// The narrow gable immediately south of the arch, Mapillary 463971901379886.
// The 1048 mesh steps back behind the balcony. Leave the rear roof intact.
function gableHouse(box, bay, w, sign, threshold) {
  const mid = w / 2,
    plaster = 0xaba099,
    tile = 0x98543c;
  const entry = threshold();
  box(mid, entry - 0.4, 0.01, w, 6.91 - entry, 1.72, plaster);
  bay(mid, entry + 0.18, w - 0.6, 2.21, 0.91, 3);
  box(mid, 3.92, 1.04, w + 0.12, 0.16, 1.04, ivory);
  box(mid, 4.08, 1.47, w, 0.73, 0.13, plaster);
  bay(mid, 4.32, w - 0.52, 1.92, 0.91, 2);
  grille(box, mid, 4.47, 1.57, w - 0.12, 0.83, 0.19);
  for (const side of [-1, 1]) {
    box(mid + side * (mid - 0.18), 4.1, 0.98, 0.14, 2.22, 0.16, ivory);
    box(
      mid + side * w * 0.25,
      6.87,
      0.16,
      Math.hypot(mid, 0.82) + 0.25,
      0.14,
      2.02,
      tile,
      METAL,
      -side * Math.atan2(0.82, mid)
    );
  }
  // Stepped infill concealed at the eaves by the tilted tile edges.
  for (let j = 0; j < 12; j++) {
    const rise = 0.82 * (1 - Math.abs((j + 0.5) / 6 - 1));
    box((w * (j + 0.5)) / 12, 6.5, 0.01, w / 12 + 0.002, rise + 0.035, 1.72, plaster);
  }
  box(mid, 6.48, 0.94, 0.11, 0.19, 0.12, steel);
  // Mapillary 463971901379886. Project the gate in the fence plane
  // into this wall's slightly oblique frame.
  const gate = 1.37;
  for (const side of [-1, 1]) {
    box(gate + side * 0.68, entry - 0.4, 4.59 - side * 0.15, 0.21, 2.74, 0.21, ivory);
    box(gate + side * 0.48, entry + 2.49, 4.22, 1.06, 0.12, 1.49, tile, METAL, -side * 0.31);
  }
  box(gate, entry + 2.28, 4.22, 1.92, 0.13, 1.48, ivory);
  box(gate, entry + 2.38, 4.22, 1.08, 0.16, 1.38, plaster);
  // Dark recessed jambs around the balcony opening.
  for (const side of [-1, 1]) box(mid + side * (mid - 0.24), 4.39, 1.0, 0.08, 1.78, 0.06, 0x302725);
  box(mid, 4.32, 1.05, w - 0.4, 0.07, 0.11, ivory);
  box(mid, 6.14, 1.05, w - 0.4, 0.07, 0.11, ivory);
}

function tileBrow(box, u, z, depth) {
  box(u, z, depth, 2.28, 0.115, 0.61, 0x824c37);
  for (let j = -5; j <= 5; j++) box(u + j * 0.2, z - 0.045, depth + 0.03, 0.12, 0.115, 0.65, 0xa3694a);
}

function archHouse(box, bay, w) {
  // The export contains the projecting ground-floor bays up to 1.2 m
  // ahead of the wall plane. Keep the window trim clear of those vertices.
  box(w / 2, -0.2, 0.7, w, 7.37, 1.48, 0xcebf9e);
  for (const u of [2.19, 6.45]) {
    bay(u, 4.24, 1.04, 1.58, 1.52, 2);
    for (const side of [-1, 1]) box(u + side * 0.55, 4.2, 1.62, 0.08, 1.68, 0.1, 0x684536);
    box(u, 5.81, 1.62, 1.18, 0.08, 0.1, 0x684536);
    // Raised stucco outlines below the upper windows.
    for (const side of [-1, 1]) {
      box(u + side * 1.2, 3.68, 1.48, 0.074, 2.68, 0.09, ivory);
      box(u + side * 0.95, 3.64, 1.48, 0.57, 0.08, 0.09, ivory);
      box(u + side * 0.42, 3.44, 1.48, 0.72, 0.09, 0.09, ivory, 0, side * 0.59);
    }
    box(u, 3.22, 1.48, 0.2, 0.17, 0.09, ivory);
    box(u, 4.11, 1.62, 1.7, 0.15, 0.37, ivory);
    tileBrow(box, u, 6.22, 1.69);
  }
  // Low curved crown over the right window, pierced vent on the left.
  for (let j = -6; j <= 6; j++) {
    const h = 0.49 * (1 - (j / 7) ** 2);
    box(2.19 + j * 0.112, 7.13, 1.25, 0.113, h + 0.06, 0.42, 0xcebf9e);
  }
  box(2.19, 6.96, 1.51, 0.31, 0.31, 0.1, 0x9d856b, 0, Math.PI / 4);
  box(2.19, 7.03, 1.58, 0.17, 0.17, 0.09, ivory, 0, Math.PI / 4);
  box(6.45, 6.56, 1.46, 1.15, 0.3, 0.065, shadow);
  for (let j = -2; j <= 2; j++) {
    box(6.45 + j * 0.2, 6.56, 1.51, 0.046, 0.3, 0.04, steel, METAL, 0.52);
  }
  tileBrow(box, 2.19, 2.91, 1.86);
  bay(2.19, 0.93, 2.36, 1.85, 1.54, 3);
  grille(box, 2.19, 0.87, 1.78, 2.4, 1.98);
  box(6.45, 0.1, 1.56, 1.91, 2.3, 0.18, 0x49372c);
  // Vertical chords describe the fanlight and its pale masonry surround.
  for (let i = -16; i <= 16; i++) {
    const x = i * 0.06,
      h = Math.sqrt(1 - x * x);
    box(6.45 + x, 2.37, 1.58, 0.061, h, 0.16, shadow);
    box(6.45 + x, 2.37 + h, 1.61, 0.061, 0.135 / h, 0.24, ivory);
  }
  grille(box, 6.45, 0.18, 1.75, 1.91, 2.17);
  box(w / 2, 6.9, 1.49, w, 0.15, 0.36, ivory);
  for (const u of [0.26, 2.66, 4.64, w - 0.19]) {
    box(u, 0.06, 3.91, 0.52, 1.57, 0.4, 0xd1bf98);
    box(u, 1.63, 3.91, 0.56, 0.07, 0.44, ivory);
  }
  box(6.49, 2.49, 3.32, 4.02, 0.11, 1.65, steel);
  for (const u of [4.59, 8.39]) box(u, 0.31, 3.94, 0.086, 2.2, 0.09, steel);
  for (const u of [0.18, w - 0.18]) box(u, 3.27, 1.54, 0.26, 4.04, 0.18, ivory);
}

// Rivera, Mapillary 482303326220669 and 496608978451606 (November 2016),
// checked against 2647459282361302 (2026). Heights relative to the parapet.
// Vertical joints and mullion spacing are estimated from the street views.
function podium(box, bay, w) {
  const n = Math.round(w / 4.9),
    step = w / n;
  box(w / 2, -6, 0.23, w, 6, 1.15, 0x504e50, PLASTER);
  box(w / 2, -1.2, 0.92, w, 1.2, 0.38, 0xb5b2ad, PLASTER);
  box(w / 2, -1.3, 0.96, w, 0.1, 0.36, 0x736f6b, METAL);
  box(w / 2, -0.05, 0.99, w, 0.09, 0.33, 0xd7d2c8, METAL);
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) * step;
    box(u, -4.95, 0.86, step - 0.4, 3.32, 0.1, glass);
    box(u, -5, 0.96, 0.055, 3.42, 0.09, 0x797979, METAL);
    box(u, -2.47, 0.97, step - 0.32, 0.07, 0.09, steel, METAL);
    box(u + step / 2, -5, 0.91, 0.36, 3.7, 0.33, 0x807b76, PLASTER);
    box(u, -1.16, 1.12, 0.022, 1.11, 0.025, 0x656361);
  }
  if (!bay) return;
  // Glass guard along the open terrace between towers.
  box(w / 2, 0, 0.9, w, 1.01, 0.045, railingGlass);
  box(w / 2, 1, 0.9, w, 0.055, 0.075, steel);
  for (let i = 0; i <= n * 2; i++) box((i * step) / 2, 0, 0.9, 0.04, 1, 0.06, steel);
}

// Extend the IM back edge by 2.4 m to meet the plinth. Share the actual
// indices so that retainingWalls sees no boundary across the entrance.
function arcadePavement(city) {
  if (city.arcadeEdge) return city.arcadeEdge;
  const { sidewalk_pos: pos, sidewalk_idx: idx } = city.arrays;
  const edge = new Map();
  for (let i = 0; i < pos.length; i += 3) {
    const dx = pos[i] - origin[0],
      dy = pos[i + 1] - origin[1];
    const s = dx * north[0] + dy * north[1],
      t = dx * north[1] - dy * north[0];
    if (s > 125 && s < 170 && Math.abs(t - 9) < 0.04) edge.set(s, i / 3);
  }
  const stations = [...edge.keys()].sort((a, b) => a - b);
  if (
    !stations.length ||
    stations[0] > 126 ||
    stations.at(-1) < 169 ||
    stations.some((s, i) => i && s - stations[i - 1] > 2.1)
  )
    return null;
  const vertices = Array.from(pos),
    faces = Array.from(idx);
  const covered = new Set();
  let previous;
  for (const s of stations) {
    const a = edge.get(s),
      b = vertices.length / 3;
    vertices.push(...point(s, 11.4), pos[3 * a + 2] + 0.035);
    covered.add(b);
    if (previous) {
      const [left, right] = previous;
      faces.push(left, right, a, a, right, b);
    }
    previous = [a, b];
  }
  city.arrays.sidewalk_pos = Float32Array.from(vertices);
  city.arrays.sidewalk_idx = Uint32Array.from(faces);
  city.coveredPavement = covered;
  city.arcadeEdge = stations.map((s) => [s, pos[3 * edge.get(s) + 2]]);
  return city.arcadeEdge;
}

// Short apron beside the stepped gable. Join the surveyed back edge of
// the sidewalk to the wall. Leave the public curb and roadway untouched.
function pavePassage(city) {
  if (city.passageEdge) return;
  const { sidewalk_pos: pos, sidewalk_idx: idx } = city.arrays;
  const edge = new Map(),
    arc = new Map();
  for (let i = 0; i < pos.length; i += 3) {
    const dx = pos[i] - origin[0],
      dy = pos[i + 1] - origin[1];
    const s = dx * north[0] + dy * north[1],
      t = dx * north[1] - dy * north[0];
    if (s >= 194.53 && s < 196.16 && t > 121.35 && t < 124.12) arc.set(t, i / 3);
    if (s > 176.6 && s < 194.53 && Math.abs(t - (121.69 + 0.1365 * (s - 176.65))) < 0.035) edge.set(s, i / 3);
  }
  const stations = [...edge.keys()].sort((a, b) => a - b);
  const curve = [...arc.keys()].sort((a, b) => b - a);
  if (curve.length !== 38 || curve.some((t, i) => i && curve[i - 1] - t > 0.12)) return;
  if (stations.length !== 11 || stations.some((s, i) => i && s - stations[i - 1] > 1.9)) return;
  const vertices = Array.from(pos),
    faces = Array.from(idx);
  const covered = (city.coveredPavement ??= new Set());
  let left;
  for (const s of stations) {
    const a = edge.get(s),
      b = vertices.length / 3;
    vertices.push(...point(s, 119.37 + 0.106 * (s - 176.14)), pos[3 * a + 2] + 0.04);
    covered.add(b);
    if (left !== undefined) faces.push(left, a, b - 1, b - 1, a, b);
    left = a;
  }
  // Close the wedge around the rounded corner using the IM arc itself.
  const pivot = vertices.length / 3 - 1;
  for (const t of curve) {
    const a = arc.get(t);
    faces.push(left, a, pivot);
    left = a;
  }
  city.arrays.sidewalk_pos = Float32Array.from(vertices);
  city.arrays.sidewalk_idx = Uint32Array.from(faces);
  city.passageEdge = stations;
}

// The canopy spans the recessed north entrance as well as the shop windows.
// Its outer edge stays inside the municipal tree line (t ~ 4.9 m).
function diamantisArcade(box, bay, w, threshold, bottom) {
  const metal = 0xa7acac,
    plinth = 0x49413e;
  const front = 31;
  box(front / 2, -2.1, -2.86, front, 2.1, 5.8, plinth);
  // Continuous glass behind the IM column line (Mapillary 805168466797526).
  // Break the reflection at the wide piers. Keep the recessed stair separate.
  for (let i = 0; i < 5; i++) bay(((i + 0.5) * front) / 5, 0.03, front / 5 - 0.22, 4.67, 0.018, 1, 0x8c9a96);
  box(front / 2, -0.12, 0.22, front, 0.48, 0.15, 0xb4afa6, PLASTER);
  box(front / 2, -0.23, 0.23, front, 0.105, 0.21, 0x34302f, METAL);
  box(front / 2, -0.14, 0.18, front, 0.25, 0.47, ivory);
  box(front / 2, 4.73, -2.5, front, 0.45, 6.1, ivory);
  for (let i = 0; i <= 20; i++) {
    const column = i % 4 === 0;
    box((i * front) / 20, 0, 0.16, column ? 0.36 : 0.065, 4.79, column ? 0.44 : 0.13, metal, METAL);
  }
  for (const z of [0.94, 3.54]) box(front / 2, z, 0.17, front, 0.07, 0.09, metal, METAL);
  // End glazing and the entrance landing facing the brick building.
  box(front + 0.06, 0, -2.8, 0.15, 4.75, 5.65, glass);
  for (let j = 0; j <= 4; j++) box(front + 0.16, 0, -j * 1.38, 0.14, 4.74, 0.1, metal, METAL);
  const stair = front + 4.3;
  box((front + w) / 2, -2.12, -4.1, w - front, 2.12, 5.8, plinth);

  const rise = -bottom / 9;
  for (let j = 0; j < 9; j++) {
    box(stair, bottom - 0.35, 1.35 - j * 0.3, 7.28, 0.35 + rise * (j + 1), 0.31, plinth);
    box(stair, bottom + rise * (j + 1) - 0.028, 1.51 - j * 0.3, 7.28, 0.027, 0.045, metal, METAL);
    box(stair, bottom + rise * (j + 1), 1.35 - j * 0.3, 0.064, 0.91, 0.064, metal, METAL);
  }
  bay(stair, 0, 7.3, 3.14, -5.48, 5);
  box(stair, 3.12, -5.44, 7.72, 0.2, 0.65, ivory, METAL);
  box(stair, 2.56, -5.32, 7.28, 0.08, 0.08, metal, METAL);
  for (const x of [stair - 3.69, stair + 3.69]) box(x, 0, -5.42, 0.19, 3.17, 0.28, metal, METAL);
  for (const x of [stair - 4, stair + 4]) box(x, -2.1, -1.95, 0.7, 2.53, 6.48, plinth);
  // Brick return at the north end of the stairs (597). Close the gap
  // between the raised landing and the chamfered LiDAR wall at s=170.66.
  box(w - 1.71, -2.35, -1.94, 5.56, 2.42, 7.58, plinth);
  box(w - 1.71, 0.07, -2, 5.56, 7.21, 7.45, 0x873e2f, BRICK);
  // One continuous support beam and fine crossbars under the clear roof.
  for (const d of [0, 1.7, 3.4, 5.1]) box(w / 2, 3.98, d, w, 0.12, 0.085, metal, METAL);
  box(w / 2, 3.73, 3.4, w, 0.26, 0.21, ivory, METAL);
  for (let i = 0; i <= 24; i++) {
    const x = (i * w) / 24;
    box(x, 4.06, 2.55, 0.08, 0.11, 5.24, ivory, METAL);
    if (i % 3 === 0) {
      const g = threshold(x) - 0.69;
      box(x, g, 3.4, 0.16, 3.75 - g, 0.16, metal, METAL);
    }
  }
}

// Transparent horizontal glazing and the sloping handrail use the same
// survey datum as the Rivera podium. Keep them out of opaque window batches.
function arcadeRoof(s0, s1, t, base, g) {
  const [x, y] = point((s0 + s1) / 2, t - 2.55);
  const roof = new Geo.Part(
    Geo.quad(s1 - s0, 5.1),
    new Geo.Finish({
      color: 0x97bfd4,
      roughness: 0.13,
      metalness: 0.28,
      side: Geo.doubleSide,
      transparent: true,
      opacity: 0.37,
      depthWrite: false,
    })
  );
  roof.rotation.order = 'YXZ';
  roof.rotation.set(-Math.PI / 2, Math.atan2(north[1], north[0]), 0);
  roof.position.set(x, base + 4.18, -y);
  roof.name = 'Diamantis canopy';
  const s = s0 + 35.3;
  const a = point(s, t - 1.65),
    b = point(s, t + 1.05);
  const start = new Geo.Point(a[0], g + 0.91, -a[1]);
  const end = new Geo.Point(b[0], base + 0.91, -b[1]);
  const rail = new Geo.Part(
    Geo.cylinder(0.043, 0.043, start.distanceTo(end), 8),
    new Geo.Finish({ color: 0xc6c8c6, metalness: 0.7, roughness: 0.26 })
  );
  rail.position.lerpVectors(start, end, 0.5);
  rail.quaternion.setFromUnitVectors(new Geo.Point(0, 1, 0), end.sub(start).normalize());
  return [roof, rail];
}

function diamantis(box, bay, w) {
  podium(box, null, w);
  const n = Math.round(w / 1.62);
  box(w / 2, 0, 0.22, w, 4.9, 1.1, glass);
  for (let i = 0; i <= n; i++) {
    const wide = i % 4 === 0;
    box((i * w) / n, 0, 0.83, wide ? 0.4 : 0.055, 4.9, wide ? 0.24 : 0.1, wide ? 0x979e9e : 0x879299, METAL);
  }
  box(w / 2, 3.85, 0.88, w, 0.07, 0.08, 0x83949d, METAL);
  box(w / 2, 4.8, 0.46, w + 0.15, 0.19, 1.92, 0x787571);
  box(w / 2, 4.97, 0.5, w + 0.23, 0.58, 1.93, 0xd6d0c4, PLASTER);
  box(w / 2, 5.55, 1.36, w, 0.94, 0.08, railingGlass);
  box(w / 2, 6.48, 1.36, w, 0.055, 0.09, steel);
  for (let i = 0; i <= n; i++) box((i * w) / n, 5.55, 1.36, 0.05, 0.94, 0.08, steel);
}

// Supplement the public tree inventory only along the photographed stretch.
// The row is absent from the municipal palm layer in the original export.
export function riveraPalms(surveyed, ground, palms) {
  const ids = surveyed.find((m) => m.userData.solanoAnchors)?.userData.solanoAnchors || [];
  if (![725, 606, 568].every((id) => ids.includes(id))) return palms;
  const result = palms.slice();
  for (const t of [32, 41, 50, 59, 68, 77, 86, 95]) {
    const [x, y] = point(122.6 - 0.14 * t, t);
    if (result.some(([px, py]) => Math.hypot(x - px, y - py) < 4)) continue;
    result.push([x, y, ground.heightAt(x, y) - 0.15, 10, 0]);
  }
  return result;
}

// Mapillary 3838457706222486, 499708051154648 and 1149618908776783.
// The brick above the undercroft projects past the dark grilles below.
function verdiReturn(box, bay, w, sign, threshold) {
  box(w / 2, -0.55, 0.12, w, 3.72, 0.28, 0x403838);
  box(w / 2, 3.17, 0.14, w, 18.93, 0.35, 0x975d49, BRICK);
  box(w / 2, 3.05, 0.21, w, 0.15, 0.52, 0x594339);
  for (let j = 0; j < 6; j++) {
    const z = 4.06 + j * 3.0;
    for (const u of [w * 0.23, w * 0.74]) {
      const wide = u > w / 2;
      box(u, z, 0.34, wide ? 1.8 : 1.02, 1.36, 0.09, 0xbab9b1, METAL);
      box(u, z + 0.055, 0.395, wide ? 1.68 : 0.91, 1.25, 0.04, glass);
      box(u, z + 0.055, 0.43, 0.047, 1.25, 0.045, 0xbab9b1, METAL);
    }
  }
  verdiFence(box, bay, w, sign, threshold);
}

function verdiFence(box, bay, w, sign, threshold = () => 0) {
  const n = Math.ceil(w / 3.1);
  for (let i = 0; i < n; i++) {
    const u = (w * (i + 0.5)) / n,
      z = threshold(u);
    box(u, z - 0.43, 0.91, w / n, 0.68, 0.22, 0x796f69);
    box(u, z + 0.23, 0.91, w / n, 1.67, 0.07, steel, GRILLE);
    box((w * i) / n, z, 0.91, 0.085, 1.98, 0.085, steel);
  }
}

// White return on Arrascaeta, above the grey base in 1501799793668940.
function verdiSide(box, bay, w) {
  box((w + 0.31) / 2, -0.4, 0.36, w + 0.31, 4.16, 1.01, 0x707477);
  box((w + 0.11) / 2, 3.76, 0.36, w + 0.11, 21.91, 1.01, 0xd3d2ca);
  condenser(box, w * 0.46, 7.54, 1.04);
  for (const u of [w * 0.26, w * 0.73]) {
    bay(u, 2.43, 2.06, 1, 0.91, 3);
    box(u, 2.43, 1.03, 2.06, 1, 0.04, steel, GRILLE);
  }
  for (let j = 0; j < 7; j++) {
    const z = 3.76 + j * 3.1;
    box((w + 0.81) / 2, z, 0.5, w + 0.81, 0.68, 1.08, 0x93989e);
    bay(w * 0.32, z + 0.82, 2.46, 1.88, 0.91, 3);
  }
}

// Only suppress procedural shops and slab balconies on the observed
// street elevations. Keep the original walls, roof and unseen returns.
export function verdiWalls(surveyed) {
  const ids = surveyed.find((m) => m.userData.solanoAnchors)?.userData.solanoAnchors || [];
  const segments = surveyed.find((m) => m.userData.riveraSegments)?.userData.riveraSegments || [];
  const blocks = surveyed.find((m) => m.userData.blockSegments)?.userData.blockSegments || [];
  const matched = new Set([607, 608, 745].filter((id) => ids.includes(id)));
  const decks = surveyed.find((m) => m.name === 'More Buceo decks');
  if (decks) matched.add(864);
  const towerFaces = decks?.userData.moreReturn ? [...moreFront, ...moreReturn] : moreFront;
  for (const [id] of segments) matched.add(id);
  for (const [id] of blocks) matched.add(id);
  return (id, x, y) => {
    if (!matched.has(id)) return false;
    const dx = x - origin[0],
      dy = y - origin[1];
    const s = dx * north[0] + dy * north[1],
      t = dx * north[1] - dy * north[0];
    if (id === 864) return nearFront(towerFaces, id, s, t, 1.15) && 'terrace';
    if (nearFront(blocks, id, s, t, 0.35)) return true;
    if (id !== 607 && id !== 608 && id !== 745) {
      if (!nearFront(segments, id, s, t, id === 597 ? 1.65 : 0.95)) return false;
      return id === 622 ? 'plaster' : true;
    }
    if (id === 745) return (t < 194 || (s > -6 && t < 211)) && 'plaster';
    if (id === 607) return t < 193 || s < 18;
    return s < 14.5;
  };
}

// The generated shop awnings and duplicated doors otherwise intersect
// the surveyed fences and basement. Restrict removal to their wall planes.
export function verdiDetails(details, surveyed) {
  if (!details) return details;
  const ids = surveyed.find((m) => m.userData.solanoAnchors)?.userData.solanoAnchors || [];
  const segments = surveyed.find((m) => m.userData.riveraSegments)?.userData.riveraSegments || [];
  const blocks = surveyed.find((m) => m.userData.blockSegments)?.userData.blockSegments || [];
  const keep = ([x, y]) => {
    const dx = x - origin[0],
      dy = y - origin[1];
    const s = dx * north[0] + dy * north[1],
      t = dx * north[1] - dy * north[0];
    if (nearFront(blocks, null, s, t, 0.78)) return false;
    if (nearFront(segments, null, s, t, 1.24)) return false;
    // Inferred doors sit proud of the wall, including a duplicate pair
    // in the bakery window. Only remove them for the rebuilt street faces.
    // On 1224 a projected entrance floats on a sloped roof return.
    if (ids.includes(1224) && Math.hypot(s + 188.1, t - 43.2) < 0.2) return false;
    if (ids.includes(1229) && Math.hypot(s + 181.5, t - 80.6) < 0.2) return false;
    if (ids.includes(1230) && Math.hypot(s + 182.2, t - 90.5) < 0.2) return false;
    if (ids.includes(1232) && Math.hypot(s + 183.1, t - 100.4) < 0.2) return false;
    if (ids.includes(1225) && Math.hypot(s + 179.8, t - 51) < 0.2) return false;
    if (ids.includes(1226) && Math.hypot(s + 180.8, t - 60.7) < 0.2) return false;
    if (ids.includes(1227) && Math.hypot(s + 180.8, t - 72.6) < 0.2) return false;
    if (replacesSouthDetail(ids, s, t)) return false;
    if (ids.includes(460) && Math.hypot(s - 236.04, t - 7.25) < 0.18) return false;
    if (ids.includes(565) && Math.hypot(s - 234.62, t + 10.1) < 0.18) return false;
    if (ids.includes(566) && Math.hypot(s - 244.63, t + 10.16) < 0.18) return false;
    if (ids.includes(607) && s > 13 && s < 16 && t > 191 && t < 201) return false;
    if (ids.includes(608) && s > 12 && s < 14 && t > 204 && t < 236) return false;
    if (ids.includes(745) && s > -15 && s < -4.5 && t > 191 && t < 207) return false;
    return true;
  };
  // Keep the exported awnings where the new street faces only replace
  // the openings. Restrict exceptions to their original anchor points.
  const retainedAwnings = [
    [617, 79.18, 257.07],
    [617, 85.36, 254.75],
    [341, -328.31, 344.96],
    [860, -201.5, 188.88],
    [537, -241.51, 344.81],
    [544, -374.08, 274.99],
  ];
  const keepAwning = (entry) => {
    const [x, y] = entry;
    if (retainedAwnings.some(([id, a, b]) => ids.includes(id) && Math.hypot(x - a, y - b) < 0.1)) return true;
    return keep(entry);
  };
  const result = {
    ...details,
    doors: details.doors.filter(keep),
    awnings: details.awnings.filter(keepAwning),
  };
  if (blocks.length && details.acs)
    result.acs = details.acs.filter(([x, y]) => {
      const dx = x - origin[0],
        dy = y - origin[1];
      return !nearFront(blocks, null, dx * north[0] + dy * north[1], dx * north[1] - dy * north[0], 0.35);
    });
  return result;
}

// Rivera's public sidewalk ends at the surveyed grass verge in front of
// Diamantis. Stitch the strip to its actual XYZ edge, leaving the paving
// and collision grid untouched. The retaining lip follows the slope.
function diamantisGarden(city) {
  const p = city.arrays.sidewalk_pos;
  const edge = new Map();
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i] - origin[0],
      y = p[i + 1] - origin[1];
    const t = x * north[1] - y * north[0],
      s = x * north[0] + y * north[1];
    if (t < 53.8 || t > 100.8 || Math.abs(s + 0.105 * t - 116.05) > 0.12) continue;
    edge.set(t, [p[i], p[i + 1], p[i + 2]]);
  }
  const stations = [...edge.keys()].sort((a, b) => a - b);
  if (stations.length < 2) return null;
  const pos = [],
    uv = [],
    indices = [];
  for (const [i, t] of stations.entries()) {
    const [x, y, z] = edge.get(t);
    const [u, v] = point(123.7 - 0.14 * t, t);
    const h = z - 0.06;
    pos.push(x, z, -y, u, h, -v, u, h - 0.82, -v);
    uv.push(t / 2, 0, t / 2, Math.hypot(x - u, y - v) / 2, t / 2, 2);
    if (i && t - stations[i - 1] < 2.2) {
      const a = (i - 1) * 3;
      indices.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
    }
  }
  if (!indices.length) return null;
  const geo = new Geo.Streams();
  geo.setAttribute('position', new Geo.Floats(pos, 3));
  geo.setAttribute('uv', new Geo.Floats(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new Geo.Part(
    geo,
    new Geo.Finish({
      map: loadTiled('leafy_grass_diff'),
      roughness: 1,
      side: Geo.doubleSide,
    })
  );
  mesh.name = 'Diamantis verge';
  mesh.userData.verge = edge;
  mesh.receiveShadow = true;
  return mesh;
}

// The generic setback repair paves gaps and can grow through the grass.
// Cap only those terrain samples beneath this measured strip after repair.
export function gradeVerge(surveyed, ground) {
  const apron = surveyed.find((m) => m.userData.apron)?.userData.apron || [];
  for (let i = 1; i < apron.length; i++) {
    const [a, z0] = apron[i - 1],
      [b, z1] = apron[i];
    for (let s = a; s < b; s += 0.5)
      for (let t = 9; t < 12.5; t += 0.5) {
        const k = ground.index(...point(s, t));
        if (k >= 0 && !ground.roofTop[k])
          ground.height[k] = Math.min(ground.height[k], z0 + ((z1 - z0) * (s - a)) / (b - a) - 0.08);
      }
  }
  const edge = surveyed.find((m) => m.userData.verge)?.userData.verge;
  if (!edge) return;
  const stations = [...edge.keys()].sort((a, b) => a - b);
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1],
      b = stations[i];
    if (b - a > 2.2) continue;
    const z0 = edge.get(a)[2],
      z1 = edge.get(b)[2];
    for (let t = a; t < b; t += 0.5) {
      const z = z0 + ((z1 - z0) * (t - a)) / (b - a);
      for (let s = 116.05 - 0.105 * t; s < 124.25 - 0.14 * t; s += 0.5) {
        const k = ground.index(...point(s, t));
        if (k >= 0 && !ground.roofTop[k]) ground.height[k] = Math.min(ground.height[k], z - 0.16);
      }
    }
  }
}
