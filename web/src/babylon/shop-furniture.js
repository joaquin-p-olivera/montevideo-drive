import { bottles, cooler, fruit, palette, produce, till } from './shop-parts.js';
import { cellUV } from './facade-atlas.js';
import { paint } from './surface-data.js';

// Rebuild the kit directly into the existing opaque interior batch. Dimensions
// in the recipe are millimetres. X runs from the corner towards Grido on Rivera.
export function shopFurniture(face, point, box, rect, w) {
  const room = 'retail-room';
  const panel = (color, l, r, b, t, d) => rect(room, paint(color), l, r, b, t, d);
  function place(parts, profiles, x0, y0, z0, sx = 1, sy = 1, sz = 1) {
    const x = (u) => x0 + (u * sx) / 1000;
    const y = (v) => y0 + (v * sy) / 1000;
    const z = (d) => z0 + (d * sz) / 1000;
    for (const [key, a, b, c, e, f, g] of parts) {
      const color = palette[key];
      if (e === undefined) {
        // Six-sided kit profiles. Bake a highlight and contact shadow into
        // the vertices; keep the shoulder and neck visible in profile.
        const rings = profiles[c];
        const rim = (i, [r, h], light) => {
          const phi = (i * Math.PI) / 3;
          // Fit the fruit to the shortened crates without stretching it vertically.
          const size = profiles === fruit ? sx * (0.88 + 0.12 * Math.sin(a)) : 1;
          const height = profiles === fruit ? 850 + (h - 850) * size + (b === -700 ? 48 : 0) : h;
          const radius = profiles === fruit ? (r * size) / sz : r;
          return [...point(x(a + r * Math.cos(phi)), y(height), z(b + radius * Math.sin(phi))), light];
        };
        for (let j = 1; j < rings.length; j++) {
          const lo = rings[j - 1],
            hi = rings[j];
          for (let i = 0; i < 6; i++) {
            const light = [0.68, 1.42, 1.06, 0.48, 0.34, 0.46][i];
            face(
              room,
              paint(color),
              rim(i, lo, light * 0.54),
              rim(i + 1, lo, light * 0.54),
              rim(i + 1, hi, light),
              rim(i, hi, light)
            );
          }
        }
        const top = rings.at(-1);
        for (const i of [0, 3])
          face(room, paint(color), ...Array.from({ length: 4 }, (_, k) => rim(k + i, top, 1.28)));
        continue;
      }
      if (key === 'drinks') continue; // LOD0 has individual bottles in front of the printed strip.
      if (g - f <= 1) panel(color, x(a), x(b), y(c), y(e), z(g));
      else box(x(a), x(b), y(c), y(e), z(g), z(g) - z(f), color, 0x514743);
      if (key === 'cold') {
        for (const offset of [-0.2, -0.05, 0.1]) {
          rect('strip', paint(0xffe4be), x0 + offset, x0 + offset + 0.105, y(1910), y(1960), z(g + 2));
        }
      }
    }
  }
  function drinks(x) {
    place(cooler, bottles, x, 0, -0.61, 1, 0.9);
    for (let i = 0; i < 4; i++) {
      const h = (0.278 + i * 0.385) * 0.9;
      rect('strip', paint(0xe1f2fc), x - 0.4, x + 0.4, h - 0.024, h - 0.009, -0.355);
      for (let j = 0; j < 6; j++) {
        const u = x + (j - 2.5) * 0.127;
        panel(
          j < 2 ? 0x267550 : j < 4 ? 0xc12219 : 0xe78c18,
          u - 0.041,
          u + 0.041,
          h + 0.085,
          h + 0.105,
          -0.398
        );
      }
    }
  }
  function crates(l, r, shallow) {
    const scale = (r - l) / 3.33;
    const back = shallow ? -0.46 : -0.94;
    box(l, r, 0.02, 0.49, shallow ? -0.17 : -0.39, -back - (shallow ? 0.17 : 0.39), 0x583d28, 0x342920);
    place(produce, fruit, l + 1.125 * scale, 0, 0, scale, 1, shallow ? 0.48 : 1);
    const dz = shallow ? 0.48 : 1;
    box(l, r, 0.85, 0.898, -0.608 * dz, 0.25 * dz, 0x854728, 0x8a5833);
    const shelf = shallow ? -0.161 : -0.38;
    // Crop one row from the same pantry atlas for the lower shelf.
    const product = (u, v) =>
      point(l + (r - l) * u, 0.08 + 0.33 * v, shelf, cellUV(1, 0.16 + u * 0.63, 0.16 + v * 0.13));
    face(
      'shop-recess',
      { r: 2.1, g: 1.92, b: 1.68 },
      product(0, 0),
      product(1, 0),
      product(1, 1),
      product(0, 1)
    );
    for (let i = 0; i < 3; i++) {
      const u = l + (0.525 + 1.14 * i) * scale;
      const d = shallow ? -0.165 : -0.35;
      panel(0x2a231e, u - 0.12, u + 0.12, 0.56, 0.7, d);
      panel(0xf8c961, u - 0.098, u + 0.098, 0.62, 0.672, d + 0.003);
      panel(0xfdf1d6, u - 0.074, u + 0.025, 0.586, 0.6, d + 0.003);
    }
  }
  return {
    // From a moving GT the return wall occludes most of the back panel.
    // Wrap the display down that wall, stopping before the rear shelving.
    aisle(depth, h) {
      const far = depth > 2 ? 2.71 : depth - 0.18;
      const near = depth > 2 ? 0.7 : 0.16;
      const top = Math.min(h - 0.38, 1.96);
      for (const x of [0.026, w - 0.026]) {
        const end = (u, v) =>
          point(
            x,
            0.145 + (top - 0.145) * v,
            -near - (far - near) * u,
            cellUV(1, 0.08 + 0.82 * u, 0.04 + 0.84 * v)
          );
        face('shop-recess', { r: 1.95, g: 1.82, b: 1.67 }, end(0, 0), end(1, 0), end(1, 1), end(0, 1));
        const l = x < w / 2 ? x - 0.012 : x - 0.037;
        for (const y of [0.16, 0.41, 0.68, 0.97, top])
          box(l, l + 0.049, y, y + 0.024, -near, far - near, 0xc5bcaa, 0x938a7a);
      }
    },
    market(depth) {
      if (depth < 0.6) crates(0.09, w - 0.09, true);
      else if (w < 2) drinks(w / 2);
      else {
        // Split the wide cases at the existing mullion. Reverse the order on Solano.
        const rivera = w > 2.58;
        drinks(rivera ? w * 0.73 : w * 0.26);
        if (rivera) crates(0.09, w * 0.46, false);
        else crates(w * 0.51, w - 0.09, false);
      }
    },
    iceCream() {
      place(till, [], w - 0.81, 0, -1.99);
      // Scalloped metal tubs, rim lights and scoops above the freezer.
      for (let i = 0; i < 6; i++) {
        const x = w * 0.42 + i * 0.215;
        box(x - 0.005, x + 0.195, 0.782, 0.803, -0.949, 0.28, 0xdadcd6, 0x757679);
        const colors = [0xef968c, 0xb1d399, 0xffe7b3, 0x743d26, 0xca8745, 0xf3c387];
        for (let j = 0; j < 3; j++) {
          const u = x + 0.035 + 0.057 * j;
          const scoop = (angle, d) =>
            point(
              u + 0.032 * Math.cos(angle),
              0.857 + (0.032 + 0.012 * Math.sin(i + j)) * Math.sin(angle),
              d
            );
          for (let k = 0; k < 4; k++) {
            const a = (k * Math.PI) / 4,
              b = a + Math.PI / 4;
            face(
              room,
              paint(colors[i]),
              scoop(a, -0.978),
              scoop(b, -0.978),
              scoop(b, -1.135),
              scoop(a, -1.135)
            );
            face(room, paint(colors[i]), scoop(a, -0.978), scoop(b, -0.978), point(u, 0.857, -0.978));
          }
        }
      }
      // Tapered stacks of serving cups, with a lit price board above the till.
      for (let j = 0; j < 3; j++) {
        const x = w - 0.66 + j * 0.114,
          top = 1.36 + j * 0.064;
        for (let i = 0; i < 6; i++) {
          const edge = (n, r, h) =>
            point(x + Math.cos((n * Math.PI) / 3) * r, h, -1.99 + Math.sin((n * Math.PI) / 3) * r);
          face(
            room,
            paint(i === 1 ? 0xebecdc : 0xacc6de),
            edge(i, 0.037, 1.215),
            edge(i + 1, 0.037, 1.215),
            edge(i + 1, 0.052, top),
            edge(i, 0.052, top)
          );
        }
        for (let h = 1.25; h < top; h += 0.03) panel(0x255a93, x - 0.043, x + 0.043, h, h + 0.012, -1.936);
      }
      box(w * 0.35, w * 0.65, 0.976, 1.51, -2.82, 0.06, 0x123c71, 0x36353a);
      for (let j = 0; j < 5; j++) {
        const y = 1.035 + j * 0.091;
        panel(0xe5efee, w * 0.37, w * (0.48 + 0.023 * (j % 3)), y, y + 0.022, -2.81);
        panel(0xffdc83, w * 0.59, w * 0.63, y, y + 0.022, -2.81);
      }
    },
  };
}
