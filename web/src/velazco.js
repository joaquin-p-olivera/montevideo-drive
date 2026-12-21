// Rivera at Velazco. Each row can independently fall back to the city mesh.
// Signage and openings from Mapillary 1379657237250733 and 1577698860336738.
import { METAL, PLASTER, RAIL, SHUTTER } from './exterior.js';

const steel = 0x737577,
  graphite = 0x333637,
  enamel = 0x9e2826,
  chalk = 0xdbd8ce;
export const raceFronts = [
  [438, 55.08, 369.21, 52.93, 383.47, 4.55, rivera, 1, 4.62],
  [438, 53.14, 366.55, 41.7, 364.96, 4.55, velazco, -1, 4.61],
  [438, 53.14, 366.55, 55.08, 369.21, 4.55, corner, 1, 4.55],
  [438, 48.42, 371.12, 46.28, 382.43, 8.53, upper, 1, 9.04],
  [438, 48.42, 371.12, 41.05, 369.63, 8.53, upper, -1, 8.59],
];

function fascia(box, sign, w, color) {
  box(w / 2, 3.12, 0.22, w + 0.12, 1.42, 0.52, color, METAL);
  box(w / 2, 3.05, 0.24, w + 0.12, 0.07, 0.55, graphite, METAL);
  // One atlas strip per plane instead of individual ceramic squares.
  sign('damero', 4.32, 0.494, '#dedcd3', '#262527', w / 2, w, 0.24);
  box(w / 2, 4.54, 0.12, w, 0.42, 0.047, graphite, RAIL);
}

function showroom(box, bay, ground, u, width) {
  const z = ground(u) + 0.14;
  box(u, z - 0.55, 0.1, width + 0.13, 0.64, 0.26, graphite, METAL);
  box(u, z + 0.09, 0.16, width + 0.08, 0.065, 0.22, enamel, METAL);
  bay(u, z + 0.16, width, 2.93 - z, 0.09, Math.ceil(width / 1.6), 0x455056, true);
  box(u, z + 0.16, 0.28, width, 2.93 - z, 0.025, steel, RAIL);
}

function rivera(box, bay, w, sign, ground) {
  fascia(box, sign, w, steel);
  showroom(box, bay, ground, 3.72, 7.16);
  sign('Indian', 3.69, 0.506, '#767678', '#982d27', 3.75, 3.7, 0.91);
  box(8.52, ground(8.52), 0.17, 1.96, 3.09 - ground(8.52), 0.17, 0xc2beb5, SHUTTER);
  const width = w - 9.97,
    u = w - width / 2 - 0.18;
  showroom(box, bay, ground, u, width);
  for (const edge of [-1, 1])
    box(u + (edge * width) / 2, ground(u), 0.29, 0.14, 3.2 - ground(u), 0.15, 0xe46318, METAL);
  sign('KTM', 3.64, 0.51, '#e16a21', '#1d1b1c', u, width + 0.14, 1.08);
}

function velazco(box, bay, w, sign, ground) {
  fascia(box, sign, w, chalk);
  for (const u of [w * 0.25, w * 0.75]) showroom(box, bay, ground, u, w / 2 - 0.36);
  sign('HONDA', 3.65, 0.51, '#aa191e', '#f3ede7', w * 0.76, w * 0.48, 0.96);
  sign('Indian', 3.68, 0.51, '#dad7cd', '#952723', w * 0.25, 3.65, 0.86);
}

function corner(box, bay, w, sign, ground) {
  fascia(box, sign, w, steel);
  showroom(box, bay, ground, w / 2, w - 0.28);
  sign('CAFÉ RACE', 4.24, 0.54, '#747576', '#e5dbca', w / 2, 2.48, 1.19);
  sign('Indian', 3.43, 0.52, '#767678', '#982d27', w / 2, 2.28, 0.55);
}

function upper(box, bay, w) {
  box(w / 2, 4.49, 0.05, w, 4.01, 0.14, chalk, PLASTER);
  box(w / 2, 8.48, 0.12, w, 0.14, 0.3, 0x894940, METAL);
  for (const u of [0.28 * w, 0.72 * w]) {
    box(u, 4.84, 0.14, 1.47, 2.65, 0.09, graphite, METAL);
    box(u, 4.9, 0.2, 1.32, 2.52, 0.08, 0xa6a6a2, SHUTTER);
    box(u, 4.8, 0.23, 1.56, 0.1, 0.31, chalk);
  }
}

export function turquoise(box, bay, w, sign, ground) {
  const z = ground();
  box(w / 2, z - 0.52, 0.07, w, 4.22, 0.18, 0x549f98, PLASTER);
  for (const u of [w / 6, w / 2, (w * 5) / 6]) {
    box(u, z + 0.04, 0.21, w / 3 - 0.27, 2.68, 0.14, 0xd1cec5, SHUTTER);
    box(u, z + 2.7, 0.28, w / 3 - 0.17, 0.2, 0.26, 0x868880, METAL);
  }
  box(w / 2, z + 3.7, 0.07, w, 7.82 - z - 3.7, 0.2, 0xbcb8ab, PLASTER);
  box(w / 2, z + 3.55, 0.45, w, 0.23, 1.06, chalk);
  bay(w / 2, z + 3.81, w * 0.68, 2.32, 0.21, 3);
  box(w / 2, z + 3.78, 0.93, w, 1.03, 0.05, graphite, RAIL);
}
