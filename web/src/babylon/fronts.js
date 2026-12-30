import { skin } from './solano-skin.js';
import { shopFittings, shopPrint } from './corner-shop.js';
import { photoBay } from './facade-shops.js';
import { retailStrips } from '../rivera-lab/strips.js';
import { solanoStation } from '../solano.js';
import { channel, paint, triangles } from './surface-data.js';
import { displayBays } from '../rivera-lab/display.js';

// Four independent corners per face keep joints, normals and metre UVs crisp.
function unit(box) {
  const pos = [],
    indices = [],
    uv = [];
  for (const [axis, sign] of box
    ? [
        [0, 1],
        [0, -1],
        [1, 1],
        [1, -1],
        [2, 1],
        [2, -1],
      ]
    : [[2, 1]]) {
    const start = pos.length / 3;
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      const point = [0, 0, 0];
      point[axis] = box ? sign * 0.5 : 0;
      point[axis === 0 ? 2 : 0] = (u - 0.5) * (axis === 0 ? -sign : axis === 2 ? sign : 1);
      point[axis === 1 ? 2 : 1] = (v - 0.5) * (axis === 1 ? -sign : 1);
      pos.push(...point);
      uv.push(u, v);
    }
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  return triangles(pos, indices, null, uv);
}
const pane = unit(false),
  box = unit(true);
function place([x, y, z], angle, u, v, out, w, h, d = 1, turn = 0) {
  const a = Math.cos(angle),
    b = Math.sin(angle),
    c = Math.cos(angle + turn),
    s = Math.sin(angle + turn);
  return {
    elements: [
      w * c,
      0,
      -w * s,
      0,
      0,
      h,
      0,
      0,
      d * s,
      0,
      d * c,
      0,
      x + a * u + b * out,
      y + v,
      z - b * u + a * out,
      1,
    ],
  };
}
// Reassign existing triangles along both shop faces. Keep the original
// grade, curb and walkable surface, including the corner between strips.
export function retailPaving(part, add) {
  const p = part.attributes.position,
    src = part.index.array;
  const rest = [],
    positions = [],
    colors = [],
    uv = [],
    indices = [];
  const station = (i) => solanoStation(p.getX(i), -p.getZ(i));
  // Three complete half-metre rows stop before the irregular overlap
  // with the municipal walk. The turn has a separate 0.50 m grid.
  const inside = ([s, t]) =>
    (s >= 93.85 && s <= 95.42 && t >= -29.5 && t <= -9.52) ||
    (s >= 83.93 && s <= 95.42 && t >= -11.05 && t <= -9.52);
  for (let k = 0; k < src.length; k += 3) {
    const a = src[k],
      b = src[k + 1],
      c = src[k + 2];
    if (
      p.getX(a) < -116 ||
      p.getX(a) > -88 ||
      p.getZ(a) < -192 ||
      p.getZ(a) > -172 ||
      !inside(station(a)) ||
      !inside(station(b)) ||
      !inside(station(c))
    ) {
      rest.push(a, b, c);
      continue;
    }
    for (const i of [a, b, c]) {
      const [s, t] = station(i);
      // Shade the wall foot and worn outer joint on the original grid.
      const distance = Math.max(0, s - 94, t + 11);
      const edge = Math.max(0, Math.min(1, distance, 1.57 - distance, t + 29.5, s - 83.9));
      const tone = (0.38 + 0.62 * edge) * (0.91 + 0.09 * Math.sin(s * 2.1 + t * 1.65));
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
      indices.push(indices.length);
      colors.push(tone, tone, tone);
      uv.push(t / 2.4, s / 2.4);
    }
  }
  if (!indices.length) return;
  part.index = channel(Uint32Array.from(rest), 1);
  const paving = triangles(positions, indices, colors, uv);
  add('retail-paving', paving);
  return paving;
}

// Sidewalk heights use bilinear DTM samples. The GPU instead draws two
// flat triangles per 2 m cell. Only lower the render vertices where that
// diagonal would break through the slab. Leave physics and curb heights alone.
export function bedPaving(plane, { nx, ny, cell }, paving) {
  const surface = plane.attributes.position,
    slab = paving.attributes.position;
  const recess = new Map();
  function sample(x, y, z) {
    const u = x / cell + (nx - 1) / 2,
      v = z / cell + (ny - 1) / 2;
    const col = Math.floor(u),
      row = Math.floor(v);
    if (col < 0 || col >= nx - 1 || row < 0 || row >= ny - 1) return;
    const k = row * nx + col;
    const dx = u - col,
      dz = v - row;
    const a = surface.getY(k),
      b = surface.getY(k + 1),
      c = surface.getY(k + nx),
      d = surface.getY(k + nx + 1);
    const height =
      dx + dz <= 1 ? a + (b - a) * dx + (c - a) * dz : d + (c - d) * (1 - dx) + (b - d) * (1 - dz);
    const difference = height - y + 0.017;
    if (difference <= 0) return;
    for (const i of [k, k + 1, k + nx, k + nx + 1]) recess.set(i, Math.max(recess.get(i) ?? 0, difference));
  }
  for (let i = 0; i < slab.count; i += 3) {
    let x = 0,
      y = 0,
      z = 0;
    for (let k = i; k < i + 3; k++) {
      sample(slab.getX(k), slab.getY(k), slab.getZ(k));
      x += slab.getX(k);
      y += slab.getY(k);
      z += slab.getZ(k);
    }
    sample(x / 3, y / 3, z / 3);
  }
  for (const [i, depth] of recess) surface.array[i * 3 + 1] -= depth;
}

export function retail(
  parts,
  add,
  { riveraTrial: study, frontage, riveraDetail, integral: play, solano } = {}
) {
  const openings = parts.find((m) => m.userData.shopOpenings).userData.shopOpenings;
  const anchor = openings[displayBays(openings).indexOf(true)];
  if (!anchor) throw Error('Missing Solano display datum');
  const origin = [
    -33.72234 - 0.59271852 * 94 - 0.80540968 * 29,
    anchor.position[1] - 1.65,
    -116.12997 - 0.80540968 * 94 + 0.59271852 * 29,
  ];
  const angle = Math.atan2(0.59271852, 0.80540968);
  if (riveraDetail || solano) {
    const print = shopPrint();
    const panel = unit(false);
    const part = (side, kind, color, x, y, z, w, h, d) => {
      const matrix = place(
        origin,
        angle,
        side ? 18 + z : x,
        y,
        side ? x : -z,
        w,
        h,
        d,
        side ? -Math.PI / 2 : 0
      );
      add(kind, box, matrix, paint(color));
    };
    shopFittings(part, (cell, x, y, z, w, h) => {
      const uv = panel.attributes.uv;
      for (let i = 0; i < 4; i++) {
        const u = pane.attributes.uv.getX(i),
          v = pane.attributes.uv.getY(i);
        uv.setXY(i, ((cell % 2) + 0.02 + 0.96 * u) / 2, (1 - Math.floor(cell / 2) + 0.02 + 0.96 * v) / 2);
      }
      part(false, 'trim', 0x423e38, x, y, z - 0.009, w + 0.016, h + 0.016, 0.012);
      add('corner-print', panel, place(origin, angle, x, y, -z, w, h, 1, Math.PI), paint(0xffffff), print);
    });
  }
  const colors = {
    plinth: paint(0x989895),
    lime: { r: 0.53 / 0.171, g: 0.52 / 0.102, b: 0.48 / 0.041 },
    flashing: paint(0x59616b),
    trim: paint(0x27282b),
  };
  const g = unit(true);
  retailStrips(
    (side, kind, x, y, z, w, h, d) => {
      if ((frontage || play) && y > 4) return;
      const m = place(origin, angle, side ? 18 + z : x, y, side ? x : -z, w, h, d, side ? -Math.PI / 2 : 0);
      const uv = box.attributes.uv;
      for (let i = 0; i < uv.count; i++)
        g.attributes.uv.setXY(i, (x + w * uv.getX(i)) / 1.8, (y + h * uv.getY(i)) / 1.8);
      add(kind, g, m, colors[kind]);
    },
    { render: 'lime', concrete: 'plinth', alloy: 'flashing', trim: 'trim' }
  );
  if (frontage || play) {
    // Keep Play's 28 cm rib spacing on both streets. The surveyed
    // frontage study retains its finer pitch and individual facet shading.
    for (const side of [false, true]) {
      const from = side ? -0.72 : 3.6,
        end = side ? 10 : 18.72;
      const count = Math.round((end - from) / (frontage ? 0.19 : 0.28));
      const pitch = (end - from) / count;
      const at = (u, offset) =>
        place(origin, angle, side ? 18 + offset : u, 0, side ? u : -offset, 1, 1, 1, side ? -Math.PI / 2 : 0);
      if (solano) {
        add('solano-enamel', skin(from, end), at(0, 0));
        continue;
      }
      const positions = [],
        indices = [],
        rgb = [],
        uv = [],
        normals = [];
      for (let i = 0; i < count; i++) {
        const u = from + i * pitch;
        const folds = [
          [0, 0.16],
          [0.49, 0.16],
          [0.62, 0.212],
          [0.88, 0.212],
          [1, 0.16],
        ];
        for (let k = 1; k < folds.length; k++) {
          const start = positions.length / 3;
          const tone = [0, 0.44, 0.63, 0.87, 0.51][k] * (0.93 + 0.07 * Math.cos(1.67 * i));
          for (const [fraction, out] of [folds[k - 1], folds[k]]) {
            for (const y of [3.765, 5.802]) {
              positions.push(u + fraction * pitch, y, -out);
              if (!frontage) {
                // Use the sheet basis for filtered relief. A full-strength
                // specular normal per facet aliases at grazing angles.
                normals.push(0, 0, -1);
                uv.push((i + fraction - 0.75) / 8, y * 0.5);
              }
              const v = (frontage ? tone : 1) * (y > 5 ? 1 : 0.75);
              rgb.push(0.208 * v, 0.245 * v, 0.285 * v);
            }
          }
          indices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
        }
      }
      if (!frontage) {
        add('folded-sheet', triangles(positions, indices, rgb, uv, normals), at(0, 0));
        continue;
      }
      add('flashing', triangles(positions, indices, rgb), at(0, 0));
      const panels = Math.ceil((end - from) / 1.8);
      const width = (end - from) / panels;
      for (let i = 0; i < panels; i++) {
        const u = from + (i + 0.5) * width;
        const matrix = place(
          origin,
          angle,
          side ? 18.738 : u,
          3.335,
          side ? u : -0.738,
          width - 0.008,
          0.784,
          0.034,
          side ? -Math.PI / 2 : 0
        );
        add('trim', box, matrix, paint([0x767c7d, 0x747a7b, 0x787e7f][i % 3]));
      }
    }
  }
  if (study || frontage || solano) {
    // Match the two canopy returns, folded top cap and downlights in the
    // street survey. Reuse the metal and lamp batches across both faces.
    for (const side of [false, true]) {
      const start = side ? 0 : 3.7,
        end = side ? 10 : 18;
      function detail(kind, color, u, y, offset, w, h, d) {
        const m = place(
          origin,
          angle,
          side ? 18 + offset : u,
          y,
          side ? u : -offset,
          w,
          h,
          d,
          side ? -Math.PI / 2 : 0
        );
        add(kind, box, m, paint(color));
      }
      const mid = (start + end) / 2,
        length = end - start;
      detail('flashing', 0x59626a, mid, 5.84, 0.1, length, 0.08, 0.28);
      detail('trim', 0x22272a, mid, 3.78, 0.28, length, 0.06, 0.53);
      detail('flashing', 0x92999d, mid, 3.77, 0.694, length, 0.038, 0.115);
      for (let u = start + 0.78; u < end - 0.3; u += 1.86) {
        detail('trim', 0x333339, u, 2.824, 0.51, 0.25, 0.053, 0.21);
        detail('strip', 0xffebcc, u, 2.793, 0.51, 0.159, 0.011, 0.126);
      }
      for (const u of [start + 0.05, end - 0.05]) {
        detail('flashing', 0x676f73, u, 4.79, 0.195, 0.078, 2.04, 0.065);
      }
    }
    if (!frontage && !solano)
      for (const u of [4.01, 5.86]) {
        detailHandle(u);
      }
    function detailHandle(u) {
      add('flashing', box, place(origin, angle, u, 1.46, -0.227, 0.031, 0.61, 0.034), paint(0xb1b3af));
      for (const y of [1.2, 1.72])
        add('trim', box, place(origin, angle, u, y, -0.174, 0.04, 0.04, 0.106), paint(0x363636));
    }
  }
  gridoSign(parts, add);
}
export function gridoSign(parts, add) {
  // The round sign has two painted faces and an unprinted metal rim.
  for (const mesh of parts.filter((m) => m.name === 'Grido disc' || m.name === 'Grido arm')) {
    mesh.updateMatrix();
    if (!Array.isArray(mesh.material)) {
      add('trim', mesh.geometry, mesh.matrix, mesh.material.color);
      continue;
    }
    for (const group of mesh.geometry.groups) {
      const mat = mesh.material[group.materialIndex];
      const g = mesh.geometry.clone();
      g.setIndex(Array.from({ length: group.count }, (_, i) => group.start + i));
      add(mat.map ? 'roundel' : 'flashing', g, mesh.matrix, mat.color, mat.map?.image);
    }
  }
}

// All openings retain the outer pane. Only shallow bays need the
// original shelf overlay in front of their solid back.
export function shopLayers(openings, add, study = false) {
  const shelves = displayBays(openings);

  openings.forEach(({ position, angle, width: w, height: h, display }, i) => {
    function part(kind, color, u, y, out, a, b, d) {
      const g = d ? box : pane;
      add(kind, g, place(position, angle, u, y, out, a, b, d), paint(color));
    }
    // Keep the shared reflection probe and alpha. Reduce the blue cast only
    // on the recessed display cases, preserving the surveyed centre pane.
    const clear = shelves[i] && openings[i].recessed && !photoBay(openings[i]);
    part('shop-glass', clear ? 0x87918b : 0x586f7c, 0, 0, 0.062, w - 0.015, h - 0.015);
    for (const side of [-1, 1]) {
      part('trim', 0x333735, side * (w / 2 - 0.009), 0, 0.038, 0.023, h, 0.081);
      part('flashing', 0x7a8084, 0, side * (h / 2 - 0.009), 0.034, w, 0.022, 0.081);
    }
    if (openings[i].recessed) return;
    if (study && shelves[i]) {
      for (const edge of [-1, 1]) {
        part('trim', 0x353b3a, edge * (w / 2 - 0.034), 0, 0.109, 0.045, h, 0.122);
      }
      part('shelf', 0x746c64, 0, -h / 2 + 0.069, 0.018, w - 0.075, 0.026, 0.034);
      part('flashing', 0x747571, 0, -h / 2 + 0.035, 0.127, w, 0.064, 0.179);
      part('trim', 0x252729, 0, h / 2 - 0.042, 0.117, w, 0.083, 0.173);
      return;
    }
    if (shelves[i] && photoBay(openings[i])) return;
    if (shelves[i]) {
      // Horizontal shelf edges and the two light strips in the Rivera survey.
      for (const v of [237, 355, 428, 501])
        part('shelf', 0x76766c, 0, (0.5 - v / 512) * h, 0.012, w - 0.06, 0.02, 0.028);
      for (const v of [60, 115])
        part('strip', 0xfdeecd, 0, (0.5 - v / 512) * h, 0.014, w * (v === 60 ? 0.95 : 0.62), 0.013, 0.018);
    } else if (display) {
      // Recessed dark aperture and a transom. Don't infer merchandise.
      part('trim', 0x303940, 0, h * 0.31, 0.061, w, 0.039, 0.044);
    }
  });
}

export function frontFinish(mat, kind) {
  if (kind === 'retail-logo') {
    mat.albedoTexture.hasAlpha = true;
    mat.transparencyMode = 1;
    mat.alphaCutOff = 0.41;
    mat.emissiveTexture = mat.albedoTexture;
    mat.emissiveColor.set(0.36, 0.36, 0.34);
  } else if (kind === 'retail-room') {
    // Interior bakes use vertex radiance behind the reflective outer pane.
    mat.unlit = true;
  } else if (kind === 'shop-glass') {
    mat.alpha = 0.37;
    mat.roughness = 0.095;
    mat.metallic = 0.51;
  } else if (kind === 'strip') {
    mat.emissiveColor.set(0.84, 0.72, 0.51);
  } else if (kind === 'display') {
    mat.roughness = 0.73;
    mat.metallic = 0;
    mat.albedoColor.set(0.81, 0.85, 0.82);
  } else if (kind === 'store') {
    mat.albedoColor.set(2.6, 2.7, 2.8);
    mat.metallic = 0.22;
  }
}

// Match the style-3 bands in facade.js at district scale. The projected
// frontage is a proxy, registered by elevation across adjacent LiDAR parts.
export function towerBands() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const c = canvas.getContext('2d');
  function rect(color, x, y, w, h) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  rect('#242b33', 0, 0, 512, 256);
  for (let i = 0; i < 4; i++) {
    const x = i * 128;
    rect(['#43535f', '#374b5a', '#39434b', '#58646d'][i], x + 2, 55, 124, 118);
    rect('#899ba0', x + 2, 173, 124, 78);
    rect('#c2cbcc', x + 2, 176, 124, 3);
    rect('#29313a', x + 2, 186, 124, 6);
    rect('#536164', x + 2, 234, 124, 17);
  }
  rect('#d1c8af', 0, 0, 18, 256);
  rect('#dfd5bf', 494, 0, 18, 256);
  rect('#f1e8cc', 0, 0, 512, 41);
  rect('#837e71', 0, 41, 512, 6);
  const shade = c.createLinearGradient(0, 47, 0, 166);
  shade.addColorStop(0, '#141820dc');
  shade.addColorStop(1, '#161f2300');
  rect(shade, 0, 47, 512, 119);
  return canvas;
}

// The infill beside the shops ends at a constant Solano station. The
// surveyed inner edge diverges by almost three metres towards the west.
// Fit the outer courses of the render copy to the actual edge heights.
export function fitRiveraWalk(pos) {
  const rim = [],
    rows = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i);
    if (x < -160 || x > -95 || y < 148 || y > 193) continue;
    const [s, t] = solanoStation(x, y);
    if (t < -73 || t > -16) continue;
    if (Math.abs(s - 98.91 + 0.063 * t) < 0.09 && Math.abs(s - 100.2) > 0.005)
      rim.push({ s, t, h: pos.getZ(i) });
    const col = Math.round(((s - 93.9) * 13) / 6.3);
    if (
      col >= 4 &&
      col <= 13 &&
      Math.abs(s - 93.9 - (col * 6.3) / 13) < 0.001 &&
      Math.abs(((t + 70) * 119) / 59.4 - Math.round(((t + 70) * 119) / 59.4)) < 0.001
    )
      rows.push({ i, s, t });
  }
  rim.sort((a, b) => a.t - b.t);
  let fitted = 0;
  for (const { i, s, t } of rows) {
    if (t > -20) continue;
    const k = rim.findIndex((p) => p.t >= t);
    if (k < 1) continue;
    const a = rim[k - 1],
      b = rim[k];
    if (b.t - a.t > 2.1) continue;
    const u = (t - a.t) / (b.t - a.t);
    const weight = (s - 95.4) / 4.8;
    const shift = Math.max(0, a.s + u * (b.s - a.s) + 0.018 - 100.2) * weight;
    if (shift <= 0) continue;
    const h = pos.getZ(i);
    pos.setXYZ(
      i,
      pos.getX(i) - 0.59271852 * shift,
      pos.getY(i) + 0.80540968 * shift,
      h + (a.h + u * (b.h - a.h) + 0.006 - h) * weight ** 3
    );
    fitted++;
  }
  return fitted;
}
