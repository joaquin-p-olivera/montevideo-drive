import { strip } from '../world/wall-strip.mjs';
import { parapet, sash, ledge } from './edge-volume.js';
// Static facade geometry for the WebGPU driving slice. Inputs remain in the
// survey's east, north, elevation frame until vertices enter the renderer.
import { streetElevations } from './street-elevations.js';
import { linear, triangles, paint } from './surface-data.js';
import { matchedElevations, verdiWalls } from '../solano.js';
import { moreFront, moreReturn } from '../more-buceo.js';
import { towerBands } from './fronts.js';
import { cellUV, shopSheet, residenceSheet, towerSheet } from './facade-atlas.js';
import { upperPanes } from './upper-panes.js';
import { shopRecesses } from './facade-shops.js';

const tower = { r: 0.79, g: 0.79, b: 0.77 };
const frame = paint(0x434545),
  reveal = paint(0x595751);
const limestone = paint(0xc1bdb0),
  charcoal = paint(0x25272c);
const glazing = [0x394b58, 0x536370, 0x41545b, 0x475565].map((v) => paint(v));

// A single stream per finish. Faces share the same PBR textures as the
// original district. Unique vertices at creases preserve the flat normals.
function facadeStreams(add, integral, volume) {
  const sheets = {};
  function map(kind) {
    if (kind === 'tower') return (sheets.tower ??= integral ? towerSheet() : towerBands());
    if (kind === 'residential-pane') return (sheets.residential ??= residenceSheet(volume));
    if (kind === 'shop-recess') return (sheets.shop ??= shopSheet());
    return null;
  }
  let faceCount = 0;
  const streams = new Map();
  const equal = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
  function face(kind, shade, ...vertices) {
    // Extending the wall skirt can collapse very short surveyed steps.
    // Reject coincident endpoints before computing the PBR normals.
    const [a, b, c] = vertices;
    if (vertices.length === 3 && (equal(a, b) || equal(a, c) || equal(b, c))) return;
    // Release staging arrays regularly while processing the complete map.
    if (integral && faceCount >= 16384) flush();
    faceCount++;
    if (!streams.has(kind)) streams.set(kind, { xyz: [], uv: [], rgb: [], index: [] });
    const { xyz, uv, rgb, index } = streams.get(kind);
    const i = xyz.length / 3;
    for (const [x, y, z, u, v, light = 1] of vertices) {
      xyz.push(x, z, -y);
      uv.push(u, v);
      // Stone and bay UVs use the building datum. Darken at the foot
      // of each wall without projecting a continuous band across slopes.
      const masonry = integral && (kind === 'brick' || kind === 'plaster' || kind === 'wall');
      const damp = masonry ? Math.max(0, Math.min(1, 1 - v * 2.2)) : 0;
      const paneV = v * 2 - Math.floor(v * 2);
      const shadeFromSlab = integral && kind === 'residential-pane' ? 0.47 * paneV * paneV : 0;
      const value = (1 - damp * (0.21 + 0.06 * Math.cos(3 * u)) - shadeFromSlab) * light;
      rgb.push(shade.r * value, shade.g * value, shade.b * value);
    }
    index.push(i, i + 1, i + 2);
    if (vertices.length === 4) index.push(i, i + 2, i + 3);
  }
  function flush() {
    for (const [kind, { xyz, uv, rgb, index }] of streams) {
      const g = triangles(xyz, index, rgb, uv);
      add(kind, g, undefined, undefined, map(kind));
    }
    streams.clear();
    faceCount = 0;
  }
  return { face, flush };
}

const windowTint = { r: 0.84, g: 0.86, b: 0.87 };
function paneVertex(p, cell, u, v) {
  [p[3], p[4]] = cellUV(cell, u, v);
  return p;
}

function bays(face, kind, tint, b, left, right, start, end, front, distance, integral, accessMask, volume) {
  const [x, y, top, u] = left,
    [X, Y, other, U] = right;
  const length = Math.hypot(X - x, Y - y);
  const dx = (X - x) / length,
    dy = (Y - y) / length;
  const [base, , seed] = b,
    floor = b[9],
    ground = b[10];
  const pitch = integral ? 2 : kind === 'brick' ? 2.7 : 2.2;
  const vertex = (s, h, d = 0, light = 1) => [
    x + dx * s - dy * d,
    y + dy * s + dx * d,
    h,
    (u + ((U - u) * s) / length) / pitch,
    (h - base) / pitch,
    light,
  ];
  const rect = (mat, col, s, t, z, h, d = 0) =>
    face(mat, col, vertex(s, z, d), vertex(s, h, d), vertex(t, h, d), vertex(t, z, d));
  const opening = (s, t, z, h, glass, detail, cell) => {
    const layered =
      volume && detail && z - base < 9 && z - base > 0.6 && t - s > 1 && cell !== 2 && cell !== 3;
    const depth = integral ? (detail ? -0.2 - 0.095 * seed : -0.13) : detail ? -0.135 : -0.07;
    // Keep the sash fixed at the reveal and move the room behind it.
    // The four existing returns occlude the room at oblique angles.
    const back = layered ? depth - 0.44 : depth;
    if (integral) {
      const at = (u, v) => paneVertex(vertex(s + (t - s) * u, z + (h - z) * v, back), cell, u, v);
      face('residential-pane', windowTint, at(0, 0), at(0, 1), at(1, 1), at(1, 0));
    } else rect('window', glass, s, t, z, h, depth);
    // Reveal returns close the cut on all four sides, including the
    // reduced-detail tier. The outside of the wall stays on the footprint.
    // Attenuate the return toward the back of the recess. Keep a little
    // upward bounce at the sill and stronger occlusion under the lintel.
    const inner = integral ? Math.max(0.32, 1 + 2.65 * back) : 1;
    const low = integral ? inner + 0.1 : 1;
    face('trim', reveal, vertex(s, z), vertex(s, h), vertex(s, h, back, inner), vertex(s, z, back, low));
    face('trim', reveal, vertex(t, z, back, low), vertex(t, h, back, inner), vertex(t, h), vertex(t, z));
    face('trim', charcoal, vertex(s, h), vertex(t, h), vertex(t, h, back), vertex(s, h, back));
    const lip = detail ? (integral ? 0.135 : 0.105) : 0;
    face(
      'trim',
      limestone,
      vertex(s, z, back, inner),
      vertex(t, z, back, inner),
      vertex(t, z, lip),
      vertex(s, z, lip)
    );
    if (!detail) return;
    if (volume && z - base < 9 && t - s > 1) {
      sash(face, vertex, s, t, z, h, depth);
      volume.slidingFrames++;
      if (layered) {
        volume.layeredBays++;
        const inset = depth - 0.19;
        const shelf = z + 0.22 * (h - z);
        const width = (t - s) * 0.42;
        const l = cell % 2 ? s + 0.04 : t - width - 0.04;
        rect('trim', charcoal, l, l + width, z, shelf, inset);
        rect('trim', reveal, l, l + width, shelf, shelf + 0.043, inset);
        rect('trim', frame, l + 0.09, l + 0.114, shelf + 0.043, shelf + 0.27, inset);
        rect('trim', limestone, l + 0.02, l + 0.185, shelf + 0.27, shelf + 0.39, inset);
      }
      if (z - base < 3 || seed < 0.38) {
        ledge(face, vertex, s - 0.045, t + 0.045, h + 0.006, z - base < 3 && t - s > 2 ? 0.62 : 0.235);
        volume.canopies++;
      }
    }
    const mid = (s + t) * 0.5;
    // Recess the glazing behind a continuous dark seal at pedestrian height.
    const wide = integral && z - base < 3 && t - s > 2;
    if (wide) {
      const inner = depth + 0.065;
      face(
        'trim',
        charcoal,
        vertex(s, h - 0.075, inner),
        vertex(t, h - 0.075, inner),
        vertex(t, h - 0.075, depth),
        vertex(s, h - 0.075, depth)
      );
      rect('trim', charcoal, s, t, z, z + 0.036, depth + 0.053);
    }
    rect('trim', frame, mid - 0.028, mid + 0.028, z, h, depth + 0.045);
    rect('trim', frame, s, t, h - 0.075, h, depth + 0.065);
    if (wide) {
      // Close the projecting mullion on both sides. Its narrow shadow
      // follows the sun, independently of the dark gasket in the atlas.
      const l = mid - 0.028,
        r = mid + 0.028;
      face(
        'trim',
        charcoal,
        vertex(l, z, depth),
        vertex(l, h, depth),
        vertex(l, h, depth + 0.045),
        vertex(l, z, depth + 0.045)
      );
      face(
        'trim',
        frame,
        vertex(r, z, depth + 0.045),
        vertex(r, h, depth + 0.045),
        vertex(r, h, depth),
        vertex(r, z, depth)
      );
      // The residential sheet already carries stiles and seal shadows.
      // Reserve projecting jambs for wide shop windows seen at eye level.
      const frameDepth = depth + 0.048;
      rect('trim', frame, s, s + 0.044, z, h, frameDepth);
      rect('trim', frame, t - 0.044, t, z, h, frameDepth);
    }

    rect('trim', limestone, s, t, z - 0.08, z, lip);
    if (integral && ((z - base < 3 && t - s > 1.35) || (volume && z - base < 9 && t - s > 1))) {
      // Close the projecting sill viewed from below and from either jamb.
      face(
        'trim',
        charcoal,
        vertex(s, z - 0.08),
        vertex(t, z - 0.08),
        vertex(t, z - 0.08, lip),
        vertex(s, z - 0.08, lip)
      );
      for (const side of [s, t]) {
        const corners = [
          vertex(side, z),
          vertex(side, z, lip),
          vertex(side, z - 0.08, lip),
          vertex(side, z - 0.08),
        ];
        face('trim', limestone, ...(side === s ? corners : corners.reverse()));
      }
    }
  };
  let n = 0,
    rows = 0,
    previous = Math.max(start, end);
  const ceiling = Math.min(top, other);
  for (let level = 0; level <= 1 + Math.floor((ceiling - base - ground) / floor); level++) {
    const apartment = b[4] > 0;
    const shop = !level && (b[11] || (front === 2 && apartment));
    const doors = level && b[4] === 2;
    const datum = level ? base + ground + (level - 1) * floor : base;
    const low = datum + (shop ? 0.35 : doors ? 0.28 : 0.95);
    const high = datum + (level ? floor * 0.88 : shop ? ground - 0.97 : Math.min(ground - 0.5, 2.45));
    if (low < previous + 0.11 || high > ceiling - 0.18 || high - low < 0.7) continue;
    const count = Math.max(1, Math.round(length / (shop ? 4.5 : apartment ? 3.3 : 3.4)));
    const bay = length / count;
    const margin = bay * (shop ? 0.07 : doors ? 0.11 : apartment ? 0.19 : 0.23);
    face(
      kind,
      tint,
      vertex(0, rows ? previous : start),
      vertex(0, low),
      vertex(length, low),
      vertex(length, rows ? previous : end)
    );
    for (let k = 0; k < count; k++) {
      const s = k * bay + margin,
        t = (k + 1) * bay - margin;
      // Adjacent jambs share a plane and continuous survey UVs. Emit the
      // whole pier once and spend the saved triangles on visible sill ends.
      rect(kind, tint, k === 0 ? 0 : k * bay - margin, s, low, high);
      if (k === count - 1) rect(kind, tint, t, length, low, high);
      const mid = (s + t) * 0.5;
      if (level === 0 && accessMask?.(x + dx * mid, y + dy * mid, dx, dy, t - s, low, high)) {
        rect(kind, tint, s, t, low, high);
        continue;
      }
      const pane = (Math.floor(seed * 495) + k + 3 * level) % glazing.length;
      const cell = (pane + 3 * level + k) % 8;
      opening(s, t, low, high, glazing[pane], (integral || distance < 190) && level < 5, cell);
      if (integral && !shop && level < 3) {
        // A few partially lowered roller blinds, set behind the lintel.
        // Keep every shutter inside the measured strip and clear of doors.
        const drop = (seed * 37 + k * 0.73 + level * 0.41) % 1;
        if (!doors && drop > 0.61 && cell !== 2) {
          const bottom = high - (high - low) * (drop - 0.5);
          rect('trim', seed < 0.5 ? limestone : reveal, s, t, bottom, high, -0.08);
          rect('trim', frame, s, t, bottom, bottom + 0.045, -0.067);
        }
        // Shallow French balconies on selected apartment bays. The separate
        // surveyed decks, retail fronts and blank party walls never enter here.
        if (level && b[4] === 1 && seed < 0.5 && !b[3] && k === Math.floor(2 * seed * count)) {
          const a = s - 0.08,
            bEnd = t + 0.08,
            rail = low + (volume ? 0.68 : 0.45),
            projection = volume ? 0.43 : 0.2;
          if (volume) {
            ledge(face, vertex, a - 0.04, bEnd + 0.04, low - 0.22, projection + 0.04);
            for (const end of [a, bEnd])
              rect('trim', charcoal, end - 0.022, end + 0.022, low - 0.11, low, projection);
            volume.juliets++;
          }
          for (const height of [low, rail]) {
            rect('trim', charcoal, a, bEnd, height, height + 0.046, projection);
            for (const end of [a, bEnd]) {
              face(
                'trim',
                frame,
                vertex(end, height),
                vertex(end, height + 0.046),
                vertex(end, height + 0.046, projection),
                vertex(end, height, projection)
              );
            }
          }
          const bars = Math.ceil((bEnd - a) / 0.18);
          for (let j = 0; j <= bars; j++) {
            const center = a + (j * (bEnd - a)) / bars;
            rect('trim', frame, center - 0.016, center + 0.016, low + 0.046, rail, projection);
          }
        }
      }
      n++;
    }
    rows++;
    previous = high;
  }
  if (rows)
    face(kind, tint, vertex(0, previous), vertex(0, top), vertex(length, other), vertex(length, previous));
  return { n, rows };
}

// Use the same measured chords and deck elevations as the curved balcony
// assembly. The 1.36 m sliding panel spacing is the style-4 estimate from
// facade.js, not a window inventory. Never draw over the pharmacy below.
function slidingDoors(face, city, decks, integral, showcase) {
  if (!decks) return 0;
  const segments = decks.userData.moreReturn ? [...moreFront, ...moreReturn] : moreFront;
  const floor = city.buildings[864][9];
  const at = (s, t) => [
    -33.72234 - s * 0.59271852 + t * 0.80540968,
    116.12997 + s * 0.80540968 + t * 0.59271852,
  ];

  let total = 0;
  for (const [, s, t, e, f] of segments) {
    const [x, y] = at(s, t),
      [X, Y] = at(e, f);
    const length = Math.hypot(X - x, Y - y),
      dx = (X - x) / length,
      dy = (Y - y) / length;
    const count = Math.round(length / 1.36),
      pitch = length / count;
    const point = (u, z, d) => [x + dx * u + dy * d, y + dy * u - dx * d, z, u, z];
    function panel(kind, color, a, b, z, h, d) {
      face(kind, color, point(a, z, d), point(b, z, d), point(b, h, d), point(a, h, d));
    }
    for (let i = 0; i < decks.count; i++) {
      const z = decks.instanceMatrix.array[16 * i + 13],
        top = z + floor - 0.22;
      panel('trim', charcoal, 0, length, z + 0.04, top, 0.14);
      if (integral && i < 6) {
        // The slide track is behind the balcony, just above the slab.
        panel('trim', frame, 0, length, z + 0.055, z + 0.121, 0.215);
        face(
          'trim',
          limestone,
          point(0, z + 0.121, 0.155),
          point(0, z + 0.121, 0.215),
          point(length, z + 0.121, 0.215),
          point(length, z + 0.121, 0.155)
        );
        face(
          'trim',
          charcoal,
          point(0, top - 0.08, 0.14),
          point(length, top - 0.08, 0.14),
          point(length, top - 0.08, 0.22),
          point(0, top - 0.08, 0.22)
        );
      }
      for (let j = 0; j < count; j++) {
        const left = pitch * j;
        if (integral) {
          const at = (u, v) =>
            paneVertex(
              point(left + 0.04 + (pitch - 0.08) * u, z + 0.13 + (top - z - 0.22) * v, 0.155),
              (j + 5 * i) % 8,
              u,
              v
            );
          face('residential-pane', windowTint, at(0, 0), at(1, 0), at(1, 1), at(0, 1));
          if (showcase && i < 10) {
            // Adjacent leaves share a roller shade. Place it between the
            // surveyed doors and the glass balcony, clear of the railing.
            const bay = Math.floor(j / 2);
            const seed = Math.abs(Math.sin(43.1 * i + 8.4 * bay + 2.63 * s));
            if (seed < 0.58) {
              const drop = 0.24 + ((top - z - 0.58) * seed) / 0.58;
              const l = left + 0.041,
                r = left + pitch - 0.027,
                lower = top - drop;
              const fabric = paint(seed < 0.29 ? 0xbaa990 : 0xddd9cc);
              panel('trim', fabric, l, r, lower, top - 0.05, 0.265);
              panel('trim', charcoal, l, r, lower - 0.024, lower, 0.276);
              face(
                'trim',
                frame,
                point(l, lower, 0.265),
                point(l, lower, 0.316),
                point(r, lower, 0.316),
                point(r, lower, 0.265)
              );
              for (let y = lower + 0.12; y < top - 0.1; y += 0.125)
                panel('trim', limestone, l, r, y, y + 0.013, 0.277);
            }
          }
        } else
          panel(
            'window',
            glazing[(j + i) % glazing.length],
            left + 0.04,
            left + pitch - 0.04,
            z + 0.13,
            top - 0.09,
            0.155
          );
        if (i < 6) panel('trim', frame, left, left + 0.045, z + 0.08, top, 0.21);
        total++;
      }
    }
  }
  return total;
}

// Diamantis has a cream fascia below the glass and a deep shadow under
// each slab. Add a narrow physical lip only on complete wall chords. Keep
// fragmented setbacks on the same world-height grid via the tower atlas.
function slabEdges(face, A, B, start, end, floor) {
  const [x, y, h] = A,
    [X, Y, H] = B;
  const length = Math.hypot(X - x, Y - y);
  if (length < 1.75 || Math.min(h, H) - Math.max(start, end) < 24) return 0;
  const dx = (X - x) / length,
    dy = (Y - y) / length;
  const at = (s, z, d) => [x + dx * s - dy * d, y + dy * s + dx * d, z, s, z];
  const high = Math.min(h, H) - 0.6;
  let count = 0;
  for (let z = Math.ceil((Math.max(start, end) + 5.5) / floor) * floor; z < high; z += floor) {
    const low = z - 0.15 * floor;
    face('trim', limestone, at(0, low, 0.19), at(0, z, 0.19), at(length, z, 0.19), at(length, low, 0.19));
    face('trim', reveal, at(0, low, 0), at(0, low, 0.19), at(length, low, 0.19), at(length, low, 0));
    face('trim', limestone, at(0, z, 0.19), at(0, z, 0), at(length, z, 0), at(length, z, 0.19));
    count++;
  }
  return count;
}

export function neighborhood(
  city,
  ground,
  details,
  add,
  radius = 280,
  integral = false,
  street = false,
  volume = false,
  showcase = false,
  deepFronts = false,
  solano = false
) {
  const a = city.arrays,
    p = a.wall_pos;
  const covered = new Set(matchedElevations(city).rows.map(([id]) => id));
  const replaced = verdiWalls(details);
  const { face, flush } = facadeStreams(add, integral, volume);
  const stats = { openings: 0, recessedFronts: 0, terraceTriangles: 0 };
  if (integral) Object.assign(stats, { slabEdges: 0, upperPaneTriangles: 0 });
  if (city.corridor) stats.regionalFronts = 0;
  if (volume || solano || city.corridor)
    Object.assign(stats, { parapets: 0, slidingFrames: 0, layeredBays: 0, canopies: 0, juliets: 0 });
  const infill = (cell, ...triangle) =>
    face('residential-pane', windowTint, ...triangle.map((p) => paneVertex(p, cell, p[3], p[4])));

  for (let i = 0; i < a.wall_bld.length; i += 3) {
    if (city.moreAccess?.walls.has(i) || city.panelCuts?.has(i)) continue;
    const id = a.wall_bld[i],
      b = city.buildings[id];
    const x = p[3 * i],
      y = p[3 * i + 1],
      distance = Math.hypot(x + 108, y - 191);
    if (distance > radius) continue;
    const point = (k) => {
      const j = i + k,
        h = p[j * 3 + 2];
      return [p[j * 3], p[j * 3 + 1], h < b[0] + 0.05 ? b[0] - 1.5 : h, a.wall_u[j]];
    };
    const A = point(0),
      B = point(1),
      C = point(2);
    const special = replaced(id, (A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3);
    const front = a.wall_front[i];
    const kind =
      special === 'plaster' ? 'plaster' : b[4] === 3 ? 'tower' : ['plaster', 'brick'][b[5]] || 'wall';
    const tint =
      special === 'plaster' ? paint(0xd1d1ca) : { r: linear(b[6]), g: linear(b[7]), b: linear(b[8]) };
    if (integral && !special && !covered.has(id) && kind === 'plaster') {
      // Keep the survey hue dominant across every segment of a property.
      const patina = 0.79 + 0.2 * b[2];
      tint.r *= patina;
      tint.g *= patina * (0.975 + 0.025 * b[2]);
      tint.b *= patina * (0.91 + 0.13 * b[2]);
    }
    if (special === 'terrace') {
      // More Buceo already has surveyed 3D balconies. Keep the backing
      // dark and place glazing on the deck datum instead of doubling rails.
      const back = ([x, y, z, u]) => [x, y, z, u, z];
      face('trim', charcoal, back(A), back(B), back(C));
      stats.terraceTriangles++;
      continue;
    }
    const regional =
      city.corridor?.fronts.has(i) &&
      !covered.has(id) &&
      !special &&
      !city.panelCuts?.has(i + 3) &&
      !city.moreAccess?.walls.has(i + 3);
    if (regional) stats.regionalFronts++;
    const near =
      regional || (solano ? distance < 65 : volume && (distance < 180 || Math.hypot(x + 172, y + 130) < 92));
    if (
      near &&
      kind !== 'tower' &&
      !special &&
      strip(a, i) &&
      !city.panelCuts?.has(i + 3) &&
      !city.moreAccess?.walls.has(i + 3) &&
      parapet(face, A, B)
    )
      stats.parapets++;
    if (kind === 'tower') {
      if (integral && strip(a, i) && !city.moreAccess?.walls.has(i + 3) && !city.panelCuts?.has(i + 3))
        stats.slabEdges += slabEdges(face, A, B, point(5)[2], C[2], b[9]);
      const band = ([x, y, z, u]) => [x, y, z, u / (integral ? 24 : 6), z / (b[9] * (integral ? 2 : 1))];
      face(kind, tower, band(A), band(B), band(C));
      continue;
    }
    const length = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (
      !special &&
      !covered.has(id) &&
      front &&
      a.wall_front[i + 3] === front &&
      (integral || distance < 235) &&
      length > 1.72 &&
      strip(a, i) &&
      !city.moreAccess?.walls.has(i + 3) &&
      !city.panelCuts?.has(i + 3)
    ) {
      const { n, rows } = bays(
        face,
        kind,
        tint,
        b,
        A,
        B,
        point(5)[2],
        C[2],
        front,
        distance,
        integral,
        city.accessMask,
        near && stats
      );
      if (rows) {
        if (n) stats.recessedFronts++;
        stats.openings += n;
        i += 3;
        continue;
      }
    }
    const pitch = integral ? 2 : kind === 'brick' ? 2.7 : 2.2;
    const stone = ([x, y, z, u]) => [x, y, z, u / pitch, (z - b[0]) / pitch];
    face(kind, tint, stone(A), stone(B), stone(C));
    // Do not superimpose fallback glass on surveyed panels or on blank
    // ground floors. Only a tower has exposed side bays above its podium.
    if (integral && !special && !covered.has(id) && (front || b[4] === 2))
      stats.upperPaneTriangles += upperPanes([A, B, C], b, front, infill);
  }
  stats.slidingDoors = slidingDoors(
    face,
    city,
    details.find((m) => m.name === 'More Buceo decks'),
    integral,
    showcase
  );
  if (integral) stats.shopBays = shopRecesses(face, details, volume || solano, deepFronts);
  if (integral && street) Object.assign(stats, streetElevations(city, ground, face, covered, volume));
  flush();
  return stats;
}
