import { BRICK, GRILLE, METAL, PLASTER, RAIL, SHUTTER, STONE, TIMBER } from './exterior.js';

const zinc = 0x737674,
  dark = 0x393b3c,
  cream = 0xd6d0bd,
  shadow = 0x292729;

// The wall follows the original roof chord, even under a pitched roof.
// Place openings below its low end, using a common datum on sloping lots.
export function streetElevation([id, plane, finish, tint, levels, trim, doors, lower, upper = [], gate]) {
  const [s, t, end, offset, h0, h1] = plane;
  function build(box, bay, w, sign, ground) {
    const bottom = Math.min(ground(0.1), ground(w - 0.1), ground()) - 0.38;
    const z = ground(),
      top = Math.min(h0, h1);
    const pitch = (top - z) / levels;
    const face = finish === BRICK ? 0.15 : 0.13;
    const edge = finish === BRICK ? 0xbeb8a9 : cream;
    // Commercial use in the export. No tenant or branding inferred.
    const corner = trim === 'corner';
    const shop = corner || [904, 1151].includes(id);
    const framed = trim === 'frame';
    // Follow the entire chord without tilting the jambs. Extend the low
    // side into the foundation so the higher foot still reaches grade.
    const rise = h1 - h0,
      mean = (h0 + h1) / 2;
    const foot = bottom - Math.abs(rise) / 2;
    box(w / 2, foot, 0, w, mean - foot - 0.015, 2 * face, tint, finish, 0, rise);
    // Extend only to the measured eave. A sloping flashing hides the
    // transition between the surveyed mesh and the rendered wall.
    if (Math.abs(h1 - h0) < 0.5) {
      const slope = Math.atan2(h1 - h0, w);
      box(
        w / 2,
        (h0 + h1) / 2 - 0.165,
        0.127,
        Math.hypot(w, h1 - h0),
        0.13,
        0.31,
        trim === 'plain' ? tint : edge,
        finish,
        slope
      );
    }
    if (trim === 'plinth' || framed) {
      box(w / 2, bottom, 0.15, w, z + 0.53 - bottom, 0.11, 0x898379, STONE);
      box(w / 2, z + 0.53, 0.2, w, 0.059, 0.13, zinc, METAL);
    }
    if (framed) {
      for (const x of [0.095, w - 0.095])
        box(x, bottom, 0.198, 0.19, top - bottom - 0.1, 0.21, edge, PLASTER);
    }
    for (let j = 1; j < levels; j++) {
      const y = z + j * pitch;
      if (trim === 'lintel' || framed) box(w / 2, y - 0.13, 0.22, w, 0.17, 0.33, edge, PLASTER);
      else box(w / 2, y - 0.06, 0.164, w, 0.057, 0.092, zinc, METAL);
    }
    function window([x, width], floor) {
      if (shop && floor === 0) {
        const h = Math.min(2.67, pitch - 0.68);
        bay(x, z + 0.18, width, h, 0.228, Math.ceil(width / 1.32));
        box(x, z + 0.18 + h * 0.76, 0.3, width, 0.058, 0.084, dark, METAL);
        return;
      }
      // Keep the full-width glass and spandrel rhythm of the Verdi tower.
      if (trim === 'ribbon') {
        const y = z + floor * pitch + (floor ? 0.22 : 0.15);
        const h = pitch - (floor ? 0.51 : 0.45);
        bay(x, y, width, h, 0.203, Math.ceil(width / 1.42));
        if (floor) {
          box(x, y, 0.34, width, 0.89, 0.046, 0x768486, METAL);
          box(x, y + 0.89, 0.36, width, 0.047, 0.072, zinc, METAL);
        }
        return;
      }
      const tall = floor > 0 && framed;
      const sill = tall ? 0.28 : Math.min(0.95, pitch * 0.32);
      const y = z + floor * pitch + sill;
      const height = Math.min(tall ? 2.25 : 1.81, pitch - sill - 0.42);
      bay(x, y, width, height, 0.203, width > 3.7 ? 4 : width > 2.35 ? 3 : width > 1 ? 2 : 1);
      if (trim === 'lintel' || trim === 'hood') {
        const depth = trim === 'hood' && !floor ? 0.59 : 0.26;
        box(x, y + height, 0.15 + depth / 2, width + 0.19, 0.105, depth, edge, PLASTER);
      }
      if (tall) {
        box(x, y - 0.13, 0.37, width + 0.16, 0.11, 0.6, edge, PLASTER);
        box(x, y, 0.63, width, 0.86, 0.05, dark, RAIL);
        box(x, y + 0.86, 0.63, width, 0.045, 0.079, zinc, METAL);
      } else {
        const roll = height * (trim === 'plain' ? 0.16 : trim === 'plinth' ? 0.41 : 0.25);
        box(x, y + height - roll, 0.34, width - 0.086, roll, 0.057, 0xc3c1b6, SHUTTER);
        // Folded bottom slat casts a short reveal on the glass.
        box(x, y + height - roll - 0.029, 0.348, width - 0.086, 0.035, 0.075, 0x807e74, METAL);
        if (!floor && (trim === 'plinth' || trim === 'lintel'))
          box(x, y, 0.414, width, height, 0.04, dark, GRILLE);
      }
    }
    // Mahoma at Solano. Historical side elevation (Mapillary 1666864650168513).
    // Keep the current LiDAR roof and avoid assuming the old tenant remains.
    if (corner) {
      const red = 0x873e32;
      const deck = z + pitch;
      const span = Math.min(7.55, w);
      const centre = span / 2;
      box(centre, deck - 0.18, 0.6, span, 0.16, 1.15, red, PLASTER);
      box(centre, deck, 1.13, span - 0.05, 0.88, 0.048, dark, GRILLE);
      box(centre, deck + 0.88, 1.13, span - 0.02, 0.061, 0.084, red, METAL);
      for (const x of [
        0.1,
        ...lower
          .slice(1)
          .map(([x, width]) => x - width / 2 - 0.14)
          .filter((x) => x < span - 0.3),
        span - 0.1,
      ])
        box(x, z - 0.25, 0.93, 0.11, pitch + 0.13, 0.11, dark, METAL);
      for (const [x, width] of lower) {
        box(x, deck - 0.35, 0.92, width + 0.21, 0.09, 1.54, red, METAL);
        box(x, deck - 0.55, 1.65, width + 0.21, 0.21, 0.055, red, PLASTER);
      }
    } else if (shop) box(w / 2, z + Math.min(2.9, pitch - 0.46), 0.29, w, 0.25, 0.48, zinc, METAL);
    for (const opening of lower) window(opening, 0);
    for (let j = 1; j < levels; j++) for (const opening of upper) window(opening, j);
    if (gate) {
      const [x, width] = gate,
        g = ground(x);
      const height = Math.min(2.46, z + pitch - g - 0.18);
      box(x, g - 0.13, 0.25, width, height + 0.13, 0.18, shadow);
      box(x, g, 0.373, width - 0.13, height - 0.1, 0.094, zinc, SHUTTER);
      // Metal guides and bottom seal stay within the surveyed opening.
      for (const side of [-1, 1])
        box(x + side * (width / 2 - 0.044), g - 0.04, 0.41, 0.082, height + 0.04, 0.12, dark, METAL);
      box(x, g, 0.426, width - 0.15, 0.088, 0.05, dark, METAL);
      box(x, g + height, 0.32, width + 0.15, 0.11, 0.5, edge, PLASTER);
    }
    for (const x of doors) {
      // At combined entries a street number may project onto the gate.
      if (gate && Math.abs(gate[0] - x) < gate[1] / 2) continue;
      const g = ground(x),
        h = Math.min(2.35, z + pitch - g - 0.19);
      const timber = !shop && levels <= 2 && trim !== 'plain';
      box(x, g - 0.16, 0.22, 1.11, h + 0.16, 0.23, shadow);
      box(x, g, 0.346, 0.953, h - 0.079, 0.084, timber ? 0x77523f : dark, timber ? TIMBER : METAL);
      if (!timber) bay(x, g + 0.34, 0.78, h - 0.53, 0.41, 1);
      for (const side of [-1, 1]) box(x + side * 0.496, g, 0.361, 0.054, h, 0.14, dark, METAL);
      box(x, g + h - 0.056, 0.358, 1.03, 0.064, 0.13, dark, METAL);
      if (timber) {
        box(x, g + h - 0.29, 0.397, 0.86, 0.044, 0.04, 0x573d30, TIMBER);
        box(x, g + 0.026, 0.397, 0.86, 0.112, 0.027, 0x716b60, METAL);
      }
      const grip = timber ? 0.405 : 0.535;
      for (const y of [0.92, 1.17]) box(x + 0.316, g + y, grip, 0.039, 0.04, 0.104, dark, METAL);
      box(x + 0.316, g + 0.89, grip + 0.055, 0.037, 0.34, 0.041, 0xb4b3ad, METAL);
      box(x, g - 0.12, 0.366, 1.21, 0.15, 0.51, 0x968f81, STONE);
      if (trim === 'hood') box(x, g + h, 0.45, 1.33, 0.11, 0.84, edge, PLASTER);
    }
  }
  return [id, s, t, end, offset, h0, build, 1, h1];
}
