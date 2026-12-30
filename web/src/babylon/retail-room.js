import { shopFurniture } from './shop-furniture.js';
import { paint } from './surface-data.js';

// The jamb plane is d = 0. The view through each measured opening ends
// inside the footprint. Furniture and depths are visual approximations,
// not a surveyed shop floor plan. Keep the two corner rooms disjoint.
export function roomDepth(grocery, width, deep) {
  // The last two display cases share a corner. Preserve clearance there.
  if (!grocery) return deep ? 3.45 : 1.86;
  if (width < 1.5 || (width > 2 && width < 2.3)) return 0.49;
  return deep ? 1.47 : 0.98;
}

export function retailRoom(face, point, rect, type, cell, w, h, index, volume = false, deep = false) {
  const grocery = type === 'grocery';
  const ice = type === 'grido';
  const depth = roomDepth(grocery, w, deep);
  const room = 'retail-room';
  const shelf = 'shelf';
  const skin = (kind, tint, ...points) => face(kind, paint(tint), ...points.map((args) => point(...args)));

  // The lighting gradients belong to the interior. The metal outside
  // the glass receives moving shadows and local street lighting.
  function side(x, bottom, top, near, far, color) {
    skin(room, color, [x, bottom, near], [x, bottom, far], [x, top, far], [x, top, near]);
  }
  function deck(l, r, y, near, far, color) {
    skin(room, color, [l, y, near], [r, y, near], [r, y, far], [l, y, far]);
  }
  function box(l, r, b, t, d, thickness, color, edge, seated = false) {
    rect(room, paint(color), l, r, b, t, d);
    deck(l, r, t, d, d - thickness, edge);
    if (!seated) deck(l, r, b, d, d - thickness, 0x262527);
    for (const x of [l, r]) side(x, b, t, d, d - thickness, edge);
  }
  const fittings = deep && volume ? shopFurniture(face, point, box, rect, w) : null;
  const rear = -depth;
  if (volume) {
    // Thin bands along the jamb, ceiling and floor soften the transition
    // to the back panel without adding lights or blending passes.
    for (let i = 0; i < 4; i++) {
      const near = rear + 0.012 + depth * 0.054 * i;
      const far = i === 0 ? rear : near - depth * 0.054;
      const tone = [0x272325, 0x423b36, 0x595049, 0x686052][i];
      for (const x of [0.006, w - 0.006]) side(x, 0.007, h - 0.007, near, far, tone);
      deck(0.005, w - 0.005, 0.006, near, far, tone);
      deck(0.005, w - 0.005, h - 0.006, near, far, tone);
    }
  }
  for (const x of [0, w]) {
    side(x, 0, h, 0.058, rear, 0x756e60);
    for (let j = 0; j < 3; j++) {
      const f = (j + 1) / 4;
      side(x === 0 ? 0.002 : w - 0.002, 0.18, h - 0.14, -depth * f, -depth * f - 0.018, 0x433d3b);
    }
  }
  if (deep) {
    // Integrate two ceiling strips into the vertex colors once. No extra
    // point lights or light volumes are needed along the sidewalk.
    const surface = (x, z, ceiling) => {
      const u = x / 8,
        v = z / 12;
      const falloff = Math.min(1, 6 * u, 6 * (1 - u), 8 * (1 - v));
      const pool = Math.exp(-58 * (v - 0.26) ** 2) + Math.exp(-58 * (v - 0.74) ** 2);
      const energy = 0.24 + falloff * (0.31 + (ceiling ? 1.26 : 0.64) * pool) + 0.18 * (1 - v);
      return [...point(w * u, ceiling ? h : 0, 0.058 - (depth + 0.058) * v), energy];
    };
    for (const ceiling of [false, true]) {
      const color = paint(ceiling ? 0xc8c4b5 : ice ? 0xada394 : 0x888781);
      for (let i = 0; i < 8; i++)
        for (let j = 0; j < 12; j++) {
          face(
            room,
            color,
            surface(i, j, ceiling),
            surface(i + 1, j, ceiling),
            surface(i + 1, j + 1, ceiling),
            surface(i, j + 1, ceiling)
          );
        }
    }
  } else {
    deck(0, w, 0, 0.058, rear, 0x858277);
    deck(0, w, h, 0.058, rear, 0x787567);
  }
  for (const f of [0.26, 0.74]) {
    deck(0.08, w - 0.08, h - 0.064, rear * f, rear * f - 0.046, 0xffedbf);
    rect('strip', paint(0xfff5dc), 0.08, w - 0.08, h - 0.065, h - 0.048, rear * f);
  }
  for (const x of [0.018, w - 0.018]) {
    rect(shelf, paint(0x484849), x - 0.014, x + 0.014, 0, h, 0.049);
  }

  // Keep the photograph on the back of its own aperture. Neighbouring
  // bays carry staggered physical shelves with merchandise silhouettes.
  rect(
    'shop-recess',
    volume ? { r: 1.52, g: 1.38, b: 1.2 } : { r: 1.7, g: 1.62, b: 1.47 },
    0,
    w,
    0,
    h,
    rear,
    cell
  );
  if (grocery) {
    if (volume) {
      // The cooler casing, recessed grille and shelf uprights sit behind
      // the pane. Leave the centre of the photographed bay unobstructed.
      box(0.02, w - 0.02, h - 0.33, h - 0.19, -0.144, 0.144, 0x454848, 0x696961);
      for (let y = h - 0.3; y < h - 0.204; y += 0.024)
        box(0.072, w - 0.072, y, y + 0.011, -0.134, 0.012, 0x22242a, 0x858275);
      if (cell === 0) {
        box(0.05, w - 0.05, h * 0.51 - 0.026, h * 0.51 + 0.019, rear + 0.049, 0.046, 0x5e605d, 0x9b968b);
      }
      for (const f of cell === 2 || cell === 0 ? [0.055, 0.945] : [0.055, 0.485, 0.945]) {
        const x = w * f;
        box(x - 0.021, x + 0.021, 0.035, h - 0.33, -0.129, 0.046, 0x838580, 0x39383b);
        box(x - 0.011, x + 0.011, 0.075, h - 0.33, -0.121, 0.01, 0x363738, 0x211f20);
      }
    }
    if (fittings && cell !== 2 && w >= 1.18 && h >= 2.1) {
      if (depth > 1) fittings.aisle(depth, h);
      fittings.market(depth);
      return;
    }
    const palette = [0x933427, 0x997131, 0xd9c797, 0x31685c, 0x74281b, 0xa8ae8c, 0x394780, 0xbc5734];
    let seed = 139 + index * 37;
    const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
    const front = rear * 0.46;
    for (const [row, level] of [0.05, 0.32, 0.61, 0.94, 1.29].entries()) {
      const y = (h * level) / 2.3;
      const inset = cell === 2 ? 0.78 : 0.48;
      const d = rear * inset;
      const stop = cell === 2 ? w * 0.31 : w - 0.06;
      if ((cell !== 2 || row < 2) && (!volume || cell !== 0 || row < 3)) {
        box(0.04, w - 0.04, y, y + 0.028, d + 0.034, depth * (1 - inset), 0xa7a696, 0x585756);
        for (let x = 0.055; x < stop - 0.13;) {
          const color = palette[Math.floor(rand() * palette.length)];
          const width = 0.059 + rand() * 0.039;
          const height = 0.112 + row * 0.009 + rand() * 0.068;
          for (let n = 0; n < 4 && x < stop - width; n++) {
            const base = y + 0.029;
            const far = d - 0.02 - rand() * 0.02;
            const right = x + width - 0.008;
            box(x, right, base, base + height, far, 0.065, color, 0x503931, true);
            rect(
              room,
              paint(n % 3 === 1 ? 0xcab78f : 0xd5d1bb),
              x + 0.006,
              right - 0.006,
              base + height * 0.27,
              base + height * 0.49,
              far + 0.002
            );
            if (row > 1) {
              const top = base + height,
                neck = x + width * 0.31,
                lip = x + width * 0.6;
              skin(
                room,
                color,
                [x, top, far],
                [right, top, far],
                [lip, top + 0.026, far - 0.012],
                [neck, top + 0.026, far - 0.012]
              );
              rect(room, paint(color), neck, lip, top + 0.026, top + 0.056, far - 0.012);
              rect(
                room,
                paint(n % 2 ? 0xc6ad80 : 0x672724),
                neck - 0.002,
                lip + 0.002,
                top + 0.056,
                top + 0.065,
                far - 0.012
              );
              rect(room, paint(0xc6bd9e), x + 0.008, x + 0.013, base + 0.012, top - 0.012, far + 0.004);
            }
            x += width;
          }
          x += rand() * 0.065;
        }
        for (let u = 0.13; u < w - 0.16; u += 0.35)
          rect(room, paint(0xffde84), u, u + 0.07, y + 0.004, y + 0.023, d + 0.037);
      }
    }
    for (const x of [0.05, w - 0.068])
      box(x, x + 0.018, 0.012, 1.62, front + 0.052, 0.06, 0x6f6b63, 0x45413c);
    return;
  }

  if (deep) {
    // Return the back wall around a service aisle behind the counter.
    // At oblique angles these physical bays occlude the rear photograph.
    const span = (w - 0.12) / 4;
    for (let k = 0; k < 4; k++) {
      const l = 0.06 + k * span,
        r = l + span - 0.014;
      const d = rear + 0.48 + (k % 2) * 0.075;
      box(l, r, 0.035, 0.82, d, 0.45, ice ? 0x28436e : 0x494749, 0x373132);
      box(l - 0.01, r + 0.01, 0.82, 0.878, d + 0.06, 0.52, 0xdad5c9, 0xb9b7ac);
      box(l, r, h - 0.52, h - 0.14, d, 0.42, ice ? 0x284575 : 0x7b342d, 0x302522);
      rect('strip', paint(0xffefcd), l + 0.02, r - 0.02, h - 0.544, h - 0.517, d + 0.008);
      if (k === 0 || k === 3) {
        box(l, r, 0.88, 1.68, d - 0.07, 0.25, 0x24282a, 0x42474b);
        for (let j = 0; j < 3; j++) {
          const y = 0.95 + j * 0.232;
          box(l + 0.015, r - 0.015, y, y + 0.028, d, 0.19, 0xd4c4a6, 0x8e8881);
          for (let m = 0; m < 4; m++) {
            const x = l + 0.045 + m * span * 0.22;
            box(x, x + 0.047, y + 0.03, y + 0.155, d - 0.02, 0.061, ice ? 0x97bace : 0xc28452, 0x595048);
          }
        }
      }
    }
    for (const f of [0.23, 0.73]) {
      const x = w * f,
        d = -1.94;
      box(x - 0.009, x + 0.009, h - 0.46, h, d, 0.018, 0x474241, 0x201d1f);
      // A tapered pendant cut into facets instead of a billboard.
      for (let i = 0; i < 12; i++) {
        const rim = (j, r, y) => [
          x + Math.sin((j * Math.PI) / 6) * r,
          h - y,
          d + Math.cos((j * Math.PI) / 6) * r,
        ];
        skin(
          room,
          i < 6 ? 0x9c8672 : 0x685448,
          rim(i, 0.045, 0.44),
          rim(i + 1, 0.045, 0.44),
          rim(i + 1, 0.154, 0.63),
          rim(i, 0.154, 0.63)
        );
      }
      rect('strip', paint(0xffdea5), x - 0.115, x + 0.115, h - 0.658, h - 0.63, d);
    }
  }
  // Receding floor joints, an unobstructed central aisle and lit headers.
  for (let y = 0.3; y < depth; y += 0.32) deck(0, w, 0.002, -y, -y - 0.009, 0x443f3a);
  for (let x = 0.2; x < w; x += 0.35) deck(x, x + 0.008, 0.002, 0.04, rear, 0x514d44);
  for (const x of [0, w - 0.24]) {
    box(x, x + 0.24, 0.06, 1.41, -0.67, 0.97, ice ? 0x425680 : 0x4e514b, 0x63615b);
    for (let j = 0; j < 4; j++)
      box(x, x + 0.24, 0.22 + j * 0.28, 0.25 + j * 0.28, -0.63, 0.94, 0xc1bcad, 0xbeb8a9);
  }
  if (ice) {
    if (w >= 2.8) fittings?.iceCream();
    const right = w - 0.29;
    box(w * 0.41, right, 0.02, 0.79, -0.87, 0.42, 0xdddaca, 0xaaa9a3);
    box(w * 0.41, right, 0.11, 0.53, -0.855, 0.034, 0x154798, 0x133263);
    for (let j = 0; j < 6; j++) {
      const x = w * 0.42 + j * 0.215;
      box(
        x,
        x + 0.19,
        0.8,
        0.86,
        -0.96,
        0.26,
        [0xca918a, 0xb4c298, 0xe7d4aa, 0x724638, 0xb06645, 0xc4956c][j],
        0xbdbbb4
      );
    }
    for (const y of [0.88, 1.09]) box(w * 0.41, right, y, y + 0.019, -0.84, 0.06, 0xbfc1bd, 0x575858);
  } else {
    box(0.29, 0.45, 0, 0.84, -0.46, 0.19, 0x777c81, 0x363638);
    box(w - 0.45, w - 0.29, 0, 0.84, -0.46, 0.19, 0x777c81, 0x363638);
  }
  if (volume) {
    // Return the counter to the floor and close the display case ends.
    if (ice) {
      for (const edge of [w * 0.41, w - 0.31])
        box(edge, edge + 0.02, 0.79, 1.24, -0.847, 0.36, 0xb2b5b0, 0x535653);
      box(w * 0.41, w - 0.29, 1.225, 1.253, -0.837, 0.38, 0xefece0, 0x9a9a93);
    }
    for (const x of [0.07, w - 0.15]) {
      box(x, x + 0.08, 0.003, h - 0.16, -0.072, 0.11, 0x4d5153, 0x939388);
      box(x + 0.016, x + 0.064, 0.16, h - 0.23, -0.067, 0.008, 0x242a2d, 0x272629);
    }
    box(0.07, w - 0.07, h - 0.178, h - 0.068, -0.072, 0.126, 0x787773, 0x3f4341);
  }
  if (fittings) {
    // Recessed ribbed entry mat and flush threshold, clear of both door leaves.
    box(0.13, w - 0.13, 0.009, 0.016, 0.055, 0.65, 0x332e2a, 0x262628);
    for (let i = 0; i < 12; i++) deck(0.16, w - 0.16, 0.017, 0.03 - i * 0.049, 0.018 - i * 0.049, 0x615c53);
    rect('flashing', paint(0xa09e96), 0.06, w - 0.06, 0.002, 0.024, 0.091);
    if (!ice) {
      fittings.aisle(depth, h);
      for (const x of [0.37, w - 0.37]) {
        box(x - 0.021, x + 0.021, 0.84, 1.33, -0.51, 0.04, 0x727274, 0x414344);
        box(x - 0.046, x + 0.046, 1.29, 1.37, -0.49, 0.081, 0x262931, 0x545659);
        rect('strip', paint(0x5ac391), x - 0.027, x + 0.027, 1.322, 1.34, -0.481);
      }
    }
  }
  // Frosted safety band and opposing stainless-steel pulls.
  const seam = ice ? w / 3 : w / 2;
  for (const x of [seam - 0.075, seam + 0.075]) {
    rect('flashing', paint(0xccccbd), x - 0.016, x + 0.016, 0.86, 1.43, 0.126);
    for (const y of [0.87, 1.42]) deck(x - 0.016, x + 0.016, y, 0.126, 0.062, 0xa7aba8);
  }
  for (let x = 0.08; x < w - 0.13; x += 0.19)
    rect('flashing', paint(0xc0cbc6), x, x + 0.119, 1.01, 1.054, 0.079);
}
