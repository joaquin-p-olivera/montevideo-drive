// East/north metres in the Buceo export. Traced on the IM orthophoto.
// Each section follows the inland edge of the promenade and the change
// from scrub to exposed sand. The actual road and sidewalk masks win.
const sections = [
  [-310, -414, -520],
  [-300, -360, -520],
  [-288, -318, -500],
  [-280, -299, -405],
  [-260, -271, -367],
  [-240, -244, -329],
  [-220, -221, -301],
  [-200, -205, -279],
  [-180, -188, -261],
  [-160, -171, -243],
  [-140, -153, -215],
  [-120, -136, -199],
  [-100, -122, -181],
  [-80, -110, -165],
  [-60, -98, -151],
  [-40, -84, -136],
  [-20, -72, -120],
  [0, -60, -111],
  [20, -48, -99],
  [40, -36, -91],
  [60, -24, -83],
  [80, -12, -75],
  [100, 0, -66],
  [120, 12, -60],
  [140, 24, -49],
  [160, 36, -44],
  [180, 48, -38],
  [200, 60, -30],
  [220, 72, -25],
  [240, 81, -21],
  [260, 88, -17],
  [280, 93, -12],
  [300, 97, -8],
  [320, 101, -5],
  [340, 103, -2],
  [360, 105, -1],
  [380, 105, 1],
  [400, 103, 2],
  [420, 101, 3],
  [440, 97, 1],
  [460, 91, -4],
  [480, 85, -9],
];
// Footpaths between the monument, the bluff and the playing field are
// deliberately outside these rings. No classification by pixel hue there.
export const greens = [
  [
    [-44, -11],
    [-29, -3],
    [-9, 4],
    [0, 5],
    [8, 2],
    [23, -2],
    [31, -10],
    [29, -16],
    [17, -19],
    [3, -18],
    [-9, -16],
    [-30, -16],
  ],
  [
    [-1, -19],
    [14, -22],
    [24, -32],
    [28, -40],
    [12, -29],
    [-4, -24],
  ],
  [
    [14, -22],
    [28, -20],
    [35, -13],
    [36, -9],
    [46, -4],
    [65, -34],
    [68, -43],
    [57, -47],
    [40, -52],
    [34, -48],
    [26, -34],
  ],
  [
    [27, 8],
    [32, 16],
    [43, 0],
    [35, -5],
    [27, -1],
  ],
  [
    [-84, -39],
    [-70, -35],
    [-49, -32],
    [-34, -30],
    [-6, -35],
    [17, -47],
    [20, -57],
    [-22, -71],
    [-70, -86],
    [-100, -73],
  ],
  [
    [-273, -283],
    [-232, -212],
    [-212, -196],
    [-194, -201],
    [-184, -188],
    [-183, -171],
    [-166, -158],
    [-155, -155],
    [-138, -157],
    [-123, -154],
    [-111, -149],
    [-114, -157],
    [-217, -239],
  ],
  [
    [-151, -143],
    [-96, -122],
    [-31, -95],
    [2, -82],
    [-66, -117],
    [-139, -161],
    [-126, -148],
  ],
];

function contains(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[j],
      [c, d] = ring[i];
    if (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b)) inside = !inside;
  }
  return inside;
}

// null = original material, 0 = bare sand, 1 = lawn or dune grass.
// Use the same transition in the renderer and in tuft placement.
export function coastalCover(x, y, includeParks = true) {
  if (x < -310 || x > 480 || y > 105) return null;
  if (includeParks && x >= -273 && x <= 68 && y <= 16 && y >= -283 && greens.some((r) => contains(r, x, y)))
    return 1;
  let lo = 0,
    hi = sections.length - 1;
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1;
    if (sections[mid][0] < x) lo = mid;
    else hi = mid;
  }
  const [a, b, c] = sections[lo],
    [d, e, f] = sections[hi],
    t = (x - a) / (d - a);
  // Stop inside the promenade. North of it the street masks and the
  // separately surveyed parcel gardens provide the surface type.
  if (y > b + t * (e - b) - 18) return null;
  return Math.max(0, Math.min(1, 0.5 + (y - c - t * (f - c)) / 6));
}

// The 2 m surface mask is dilated around the promenade to prevent terrain
// poking through the sidewalk. The extra cells extend seaward past the
// parapet. Continue the underlay to the surveyed IM edge, leaving the
// separate walk and stair meshes and the original collision grid intact.
export function promenadeEdge(lines, x) {
  if (!lines) return null;
  for (const line of lines)
    for (let j = 1; j < line.length; j++) {
      const [a, b] = line[j - 1],
        [c, d] = line[j];
      if (a === c || x < Math.min(a, c) || x > Math.max(a, c)) continue;
      return b + ((x - a) * (d - b)) / (c - a);
    }
  return null;
}

// Sub-grid variation only inside the six-metre transition. Keep mapped
// beach, full lawn and paths unchanged. Terrain and grass share this edge.
export function duneCover(x, y, includeParks = true) {
  const cover = coastalCover(x, y, includeParks);
  if (cover === null || cover === 0 || cover === 1) return cover;
  const patches =
    0.56 * Math.sin(0.57 * x + 0.26 * y) +
    0.31 * Math.cos(0.93 * y - 0.82 * x) +
    0.13 * Math.sin(1.34 * x + 0.7 * y);
  return cover + cover * (1 - cover) * patches;
}
