// Procedural car bodies modelled on the usual Montevideo fleet (small hatchbacks and sedans, compact SUVs,
// pickups, small vans): a lofted, rounded body with tumblehome, glazing, pillars, bumpers, lights, plates,
// mirrors and wheels with rims. Paint is tinted per instance independently of glass, lamps and trim.
// Cars face +X, sit on y = 0, z is the lateral axis.
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// L length, W width, H height, wb wheelbase, r wheel radius, sill (body bottom), belt (window line),
// cab [rear, front] of the roof in units of L/2,
// shield/back: windshield and rear window run (m), bed: open cargo bed (pickups), box: van body
export const CAR_TYPES = {
  hatch: {
    L: 3.95,
    W: 1.7,
    H: 1.47,
    wb: 2.5,
    r: 0.3,
    sill: 0.3,
    belt: 0.92,
    cab: [-0.88, 0.12],
    shield: 0.85,
    back: 0.28,
  },
  wagon: {
    L: 4.56,
    W: 1.78,
    H: 1.51,
    wb: 2.65,
    r: 0.313,
    sill: 0.32,
    belt: 0.945,
    cab: [-0.875, 0.135],
    shield: 0.86,
    back: 0.23,
  },
  sedan: {
    L: 4.45,
    W: 1.74,
    H: 1.47,
    wb: 2.6,
    r: 0.31,
    sill: 0.3,
    belt: 0.93,
    cab: [-0.55, 0.15],
    shield: 0.85,
    back: 0.55,
  },
  suv: {
    L: 4.3,
    W: 1.79,
    H: 1.63,
    wb: 2.62,
    r: 0.34,
    sill: 0.42,
    belt: 1.05,
    cab: [-0.84, 0.15],
    shield: 0.75,
    back: 0.3,
  },
  pickup: {
    L: 5.3,
    W: 1.85,
    H: 1.8,
    wb: 3.08,
    r: 0.37,
    sill: 0.48,
    belt: 1.15,
    cab: [-0.25, 0.22],
    shield: 0.7,
    back: 0.05,
    bed: true,
  },
  van: {
    L: 4.4,
    W: 1.76,
    H: 1.85,
    wb: 2.7,
    r: 0.31,
    sill: 0.34,
    belt: 1.05,
    cab: [-0.98, 0.42],
    shield: 0.55,
    back: 0.02,
    box: true,
  },
};

const BLACK = [0.012, 0.014, 0.017],
  TRIM = [0.033, 0.038, 0.044],
  SILVER = [0.52, 0.54, 0.55],
  WHITE = [1, 1, 1];

function part(geometry, color) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  const data = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < data.length; i += 3) data.set(color, i);
  g.setAttribute('color', new THREE.BufferAttribute(data, 3));
  return g;
}

function box(w, h, d, x, y, z, color = BLACK) {
  return part(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
}

// Join two profiles sampled in the same order. Flip the winding on the
// opposite flank, keeping smooth normals inside each stamped panel.
function strip(first, second, flip, color = WHITE) {
  const g = new THREE.BufferGeometry(),
    idx = [];
  g.setAttribute('position', new THREE.Float32BufferAttribute([...first, ...second].flat(), 3));
  for (let i = 0, n = first.length; i < n - 1; i++) idx.push(i, i + 1, i + n, i + n, i + 1, i + n + 1);
  g.setIndex(flip ? idx.reverse() : idx);
  g.computeVertexNormals();
  return part(g, color);
}

// Store the same tyre coordinates on fixed and rolling wheels. The
// tread rotates with the wheel and cannot slide along the asphalt.
function rubberCoordinates(geometry, parts) {
  const data = new Int16Array(geometry.attributes.position.count * 3);
  let offset = 0;
  for (const part of parts) {
    const p = part.attributes.position,
      origin = part.userData.tyreOrigin;
    if (origin) {
      const [x, r, z, side] = origin;
      for (let i = 0; i < p.count; i++) {
        const j = offset + 3 * i;
        data[j] = Math.round(((p.getX(i) - x) / r) * 32767);
        data[j + 1] = Math.round(((p.getY(i) - r) / r) * 32767);
        data[j + 2] = Math.round((p.getZ(i) - z) * side * 250000);
      }
    }
    offset += 3 * p.count;
  }
  geometry.setAttribute('rubberCoord', new THREE.BufferAttribute(data, 3, true));
}

function wheel(body, x, z, r, side, near) {
  const disc = (radius, width, offset, color, segments = near ? 28 : 8) => {
    // Only the exposed face of a rotor or hub is visible behind the rim.
    if (width <= 0.014) {
      const face = new THREE.CircleGeometry(radius, segments);
      if (side < 0) face.rotateY(Math.PI);
      body.push(part(face.translate(x, r, z + side * (offset + width / 2)), color));
      return;
    }
    const g = new THREE.CylinderGeometry(radius, radius, width, segments).rotateX(Math.PI / 2);
    body.push(part(g.translate(x, r, z + side * offset), color));
  };
  if (near) {
    // Rounded shoulder, two tread channels and a swollen sidewall. Local
    // radius remains exactly r for the suspension and rolling contact.
    const profile = [
      [0.57, -0.104],
      [0.95, -0.106],
      [1, -0.074],
      [1, -0.039],
      [0.984, -0.032],
      [1, -0.025],
      [1, 0.025],
      [0.984, 0.032],
      [1, 0.039],
      [1, 0.074],
      [0.947, 0.109],
      [0.81, 0.123],
      [0.58, 0.106],
    ];
    const rubber = new THREE.LatheGeometry(
      profile.map(([f, d]) => new THREE.Vector2(r * f, d)),
      20
    );
    rubber.rotateX((side * Math.PI) / 2).translate(x, r, z);
    const tyre = part(rubber, [0.022, 0.023, 0.024]);
    tyre.userData.tyreOrigin = [x, r, z, side];
    const p = tyre.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const d = Math.abs(p.getZ(i) - z);
      if (Math.abs(d - 0.032) < 0.001) tyre.attributes.color.setXYZ(i, 0.004, 0.004, 0.004);
    }
    body.push(tyre);
  } else disc(r, 0.213, 0, BLACK);
  disc(r * 0.65, 0.014, 0.108, near ? TRIM : SILVER);
  if (!near) return;
  // Recess the rotor behind the spokes. Keep rim, bolts and sidewall in
  // the existing body batch so the far model has no extra submissions.
  disc(r * 0.51, 0.006, 0.116, [0.18, 0.175, 0.16], 20);
  disc(r * 0.32, 0.008, 0.118, TRIM, 16);
  const face = z + side * 0.119;
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5;
    const lug = new THREE.CylinderGeometry(0.009, 0.009, 0.008, 6).rotateX(Math.PI / 2);
    body.push(
      part(lug.translate(x + r * 0.14 * Math.cos(a), r + r * 0.14 * Math.sin(a), z + side * 0.138), SILVER)
    );
  }
  for (const [radius, tube, color] of [
    [0.64, 0.037, SILVER],
    [0.746, 0.009, [0.032, 0.031, 0.03]],
  ]) {
    body.push(part(new THREE.TorusGeometry(r * radius, r * tube, 4, 24).translate(x, r, face), color));
  }
  const spokes = r > 0.33 ? 6 : 5;
  for (let i = 0; i < spokes; i++) {
    const a = (i * 2 * Math.PI) / spokes;
    for (const split of [-1, 1]) {
      const spoke = new THREE.BoxGeometry(r * 0.064, r * 0.43, 0.019).rotateZ(split * 0.235);
      spoke.translate(split * 0.031, r * 0.425, 0).rotateZ(a);
      body.push(part(spoke.translate(x, r, face + side * 0.009), SILVER));
    }
    const spoke = new THREE.BoxGeometry(r * 0.137, r * 0.21, 0.029).translate(0, r * 0.21, 0);
    body.push(part(spoke.rotateZ(a).translate(x, r, face), SILVER));
  }
  disc(r * 0.18, 0.029, 0.12, SILVER, 12);
  disc(r * 0.095, 0.009, 0.137, TRIM, 10);
}

// Build the fascias in local vehicle coordinates, before roundCorners
// wraps both ends. Use the existing material batches for bulbs and trim.
function fascia({ t, type, l, width, shoulder, low, body, front, rear, plate, paint, detail }) {
  const utility = t.bed || t.box,
    tall = utility || type === 'suv';
  const chrome = [0.33, 0.36, 0.4],
    smoked = [0.044, 0.055, 0.066],
    red = [0.26, 0.004, 0.007];
  const running = [0.92, 0.96, 1],
    amber = [0.78, 0.22, 0.015];
  for (const s of [-1, 1]) {
    const x = s * l,
      h = shoulder(x),
      w = width(x);
    const nose = s > 0,
      lens = nose ? front : rear;
    const at = (d) => x + s * d;
    // Horizontal cross sections roll the bumper under the chin. End
    // vertices sit on the door shell instead of projecting past it.
    const rows = [
      [low, 0],
      [low + 0.065, 0.046],
      [low + 0.122, 0.062],
      [low + 0.26, 0.05],
      [h - 0.22, 0.023],
      [h - 0.052, 0.014],
      [h, 0],
    ];
    // Roll the boot lid above the bumper recess. A small return at
    // the latch catches daylight without a painted-on highlight.
    if (!nose && h - 0.27 > low + 0.26)
      rows.splice(
        4,
        1,
        [h - 0.27, 0.039],
        [h - 0.237, 0.022],
        [h - 0.214, 0.032],
        [h - 0.16, 0.035],
        [h - 0.11, 0.025]
      );
    const contours = rows.map(([y, depth], i) => {
      const half =
        y > h - 0.052
          ? w - (0.046 * (y - h + 0.052)) / 0.052
          : w - (0.028 * (h - 0.052 - y)) / (h - 0.052 - low);
      return [-1, -0.83, -0.54, 0, 0.54, 0.83, 1].map((q) => {
        // Interpolate the existing five bonnet stations at the extra ribs.
        const z = Math.abs(q);
        const rise = i === rows.length - 1 ? 0.025 * (z > 0.83 ? (1 - z) * 1.83 : 1 - 0.83 * z) : 0;
        return [at(depth * (1 - q ** 6)), y + rise, q * half];
      });
    });
    for (let i = 1; i < contours.length; i++) {
      const trim = i === 1 || (utility && i === 2);
      (trim ? body : paint).push(strip(contours[i - 1], contours[i], nose, trim ? TRIM : WHITE));
    }
    // Each inset is a convex polygon ordered across local Z then up.
    // Front/back use opposite winding, including on mirrored lights.
    function inset(target, outline, depth, color, side = 1) {
      const g = new THREE.BufferGeometry();
      const points = outline.flatMap(([z, y]) => [at(depth), y, z * side]);
      g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      const idx = [];
      for (let i = 2; i < outline.length; i++) idx.push(0, i - 1, i);
      g.setIndex(side === s ? idx.reverse() : idx);
      g.computeVertexNormals();
      target.push(part(g, color));
    }
    const bar = (y, span, height, depth, color) =>
      body.push(box(0.008, height, span, at(depth), y, 0, color));
    const aperture = utility ? 0.405 : type === 'suv' ? 0.368 : 0.33;
    if (nose) {
      const top = h - 0.032,
        bottom = h - (utility ? 0.23 : 0.175);
      const grille = (a, b, r) => [
        [-r * 0.76, a],
        [r * 0.76, a],
        [r, b - 0.04],
        [r * 0.94, b],
        [-r * 0.94, b],
        [-r, b - 0.04],
      ];
      inset(body, grille(bottom - 0.014, top + 0.009, aperture + 0.018), 0.036, chrome);
      inset(body, grille(bottom, top, aperture), 0.041, BLACK);
      for (let i = 0; i < 4; i++)
        bar(
          bottom + 0.022 + (i * (top - bottom - 0.04)) / 3,
          aperture * (1.51 + 0.075 * i),
          utility ? 0.014 : 0.007,
          0.049,
          i === 3 ? chrome : smoked
        );
      if (type === 'suv' || type === 'pickup') {
        for (let i = -4; i <= 4; i++)
          body.push(
            box(
              0.014,
              top - bottom - 0.016,
              0.015,
              at(0.055),
              (top + bottom) / 2,
              i * 0.065,
              [0.16, 0.18, 0.21]
            )
          );
      }
      // Lower intake narrows towards the splitter.
      const a = low + 0.064,
        b = low + 0.245;
      inset(
        body,
        [
          [-0.42, a],
          [0.42, a],
          [0.374, b],
          [-0.374, b],
        ],
        0.069,
        BLACK
      );
      for (let i = 0; i < 3; i++) bar(a + 0.018 + i * 0.033, 0.77, 0.007, 0.075, smoked);
    } else {
      bar(h - 0.235, w * 1.26, 0.013, 0.046, TRIM);
      bar(h - 0.208, w * 1.18, 0.014, 0.039, chrome);
      // Rubber loading strip and inset metal step on high bumpers.
      if (tall || type === 'wagon') {
        bar(low + 0.255, w * 1.41, 0.046, 0.058, TRIM);
        bar(low + 0.263, w * 1.19, 0.013, 0.064, smoked);
      }
      bar(h - 0.116, w * 0.72, 0.018, 0.042, chrome);
      body.push(box(0.06, 0.04, 0.15, at(0.027), h - 0.141, 0, BLACK));
      for (const side of [-1, 1]) {
        const seam = [
          [at(0.044), h - 0.235, side * w * 0.62],
          [at(0.035), h - 0.205, side * w * 0.64],
          [at(0.029), h - 0.14, side * w * 0.69],
        ];
        body.push(
          strip(
            seam,
            seam.map(([x, y, z]) => [x, y, z + 0.019]),
            s < 0,
            TRIM
          )
        );
      }
    }
    if (detail && !nose) {
      // Recess around the registration panel. A small stamped handle
      // and an unbranded oval medallion break up the broad tailgate.
      const surround = [
        [0.32, low + 0.11],
        [0.376, low + 0.236],
        [0.29, low + 0.292],
        [-0.29, low + 0.292],
        [-0.376, low + 0.236],
        [-0.32, low + 0.11],
      ];
      inset(body, surround, 0.065, smoked);
      bar(low + 0.282, 0.555, 0.012, 0.072, chrome);
      const badge = (r, d, c) =>
        body.push(
          part(
            new THREE.CircleGeometry(r, 16)
              .scale(1, 0.66, 1)
              .rotateY(-Math.PI / 2)
              .translate(at(d), h - 0.095, 0),
            c
          )
        );
      badge(0.061, 0.064, SILVER);
      badge(0.046, 0.067, smoked);
      for (const side of [-1, 1]) {
        // Split diffuser below the reflector, inset rather than luminous.
        inset(
          body,
          [
            [0.31, low + 0.02],
            [0.57, low + 0.02],
            [0.54, low + 0.082],
            [0.35, low + 0.077],
          ],
          0.081,
          chrome,
          side
        );
        inset(
          body,
          [
            [0.329, low + 0.029],
            [0.551, low + 0.029],
            [0.531, low + 0.071],
            [0.36, low + 0.066],
          ],
          0.084,
          BLACK,
          side
        );
        for (let j = 0; j < 3; j++)
          body.push(box(0.055, 0.066, 0.017, at(0.057), low + 0.022, side * (0.08 + j * 0.083), TRIM));
      }
    }
    const plateY = low + (nose ? 0.216 : 0.178);
    body.push(box(0.039, 0.158, 0.55, at(0.077), plateY, 0, TRIM));
    plate.push(
      new THREE.PlaneGeometry(0.514, 0.122).rotateY((s * Math.PI) / 2).translate(at(0.098), plateY, 0)
    );
    for (const side of [-1, 1]) {
      const z0 = nose ? aperture + 0.022 : w * 0.5,
        z1 = w - 0.038;
      const y = h - (utility ? 0.195 : 0.167),
        rise = nose && !utility ? 0.055 : 0.018;
      const shape = (pad, lo, hi) => [
        [z0 + pad, y + lo],
        [z1 - pad, y + lo + rise],
        [z1 - pad, h - hi],
        [z0 + pad, h - hi - 0.026],
      ];
      inset(body, shape(0, 0, 0.013), 0.038, BLACK, side);
      inset(lens, shape(0.012, 0.016, 0.025), 0.043, nose ? smoked : red, side);
      const mid = (z0 + z1) / 2;
      if (nose) {
        const r = utility ? 0.044 : 0.034;
        for (const [z, radius] of [
          [mid - 0.055, r],
          [mid + 0.036, r * 0.82],
        ]) {
          for (const [scale, depth, tint] of [
            [1.17, 0.049, chrome],
            [0.94, 0.056, smoked],
            [0.61, 0.063, [0.45, 0.54, 0.61]],
          ]) {
            // The lens backing conceals the back and sides of the three
            // concentric optical elements. Keep the exposed face only.
            const disc = new THREE.CircleGeometry(radius * scale, 16).rotateY(Math.PI / 2);
            (scale < 0.7 ? front : body).push(
              part(disc.translate(at(depth + 0.004), h - 0.088, side * z), tint)
            );
          }
        }
      } else {
        body.push(box(0.012, 0.029, 0.119, at(0.048), h - 0.088, side * (z0 + 0.09), chrome));
        // Horizontal lens ribs and the darker perimeter of the reflector.
        for (let i = 0; i < 3; i++) {
          const len = (z1 - z0) * 0.43;
          body.push(
            box(
              0.008,
              0.008,
              len,
              at(0.055),
              h - 0.064 - i * 0.022,
              side * (z1 - 0.039 - len / 2),
              [0.11, 0.005, 0.006]
            )
          );
        }
      }
      if (detail && !nose) {
        // Wrap a second light guide up the outboard shoulder. Leave a
        // dark gap for the tailgate seam and a separate reversing light.
        const a = z1 - 0.058;
        inset(
          rear,
          [
            [a, y + 0.047],
            [a + 0.031, y + 0.047],
            [a + 0.031, h - 0.036],
            [a, h - 0.046],
          ],
          0.068,
          [0.86, 0.009, 0.006],
          side
        );
        inset(
          body,
          [
            [z0 + 0.044, h - 0.09],
            [z0 + 0.137, h - 0.085],
            [z0 + 0.137, h - 0.064],
            [z0 + 0.044, h - 0.068],
          ],
          0.064,
          [0.6, 0.59, 0.53],
          side
        );
        body.push(box(0.021, 0.135, 0.013, at(0.061), h - 0.091, side * (z0 + 0.174), TRIM));
      }
      const band = y + 0.019;
      inset(
        lens,
        [
          [z0 + 0.016, band],
          [z1 - 0.012, band + rise],
          [z1 - 0.012, band + rise + 0.023],
          [z0 + 0.016, band + 0.022],
        ],
        0.061,
        nose ? running : [1, 0.018, 0.008],
        side
      );
      body.push(box(0.018, 0.04, 0.031, at(0.06), h - 0.065, side * (z1 - 0.034), amber));
      const tip = x - s * 0.21;
      lens.push(
        strip(
          [
            [x, h - 0.14, side * w],
            [tip, h - 0.087, side * width(tip)],
          ],
          [
            [x, h - 0.048, side * w],
            [tip, h - 0.053, side * width(tip)],
          ],
          side !== s,
          nose ? smoked : red
        )
      );
      const b = low + 0.102;
      inset(
        body,
        [
          [0.452, b],
          [w - 0.1, b + 0.012],
          [w - 0.083, b + 0.117],
          [0.49, b + 0.088],
        ],
        0.072,
        TRIM,
        side
      );
      body.push(box(0.012, 0.024, 0.119, at(0.082), b + 0.049, side * (w - 0.205), nose ? chrome : red));
    }
    if (detail && !nose && (tall || type === 'wagon')) {
      // Scuff plate returns under the bumper, with two stepped shoulders.
      const edge = (height, depth) =>
        [-0.69, -0.58, -0.42, 0, 0.42, 0.58, 0.69].map((q) => [
          at(depth - 0.056 * q * q),
          low + height + Math.max(0, Math.abs(q) - 0.42) * 0.24,
          q * w,
        ]);
      body.push(
        strip(edge(0.007, 0.041), edge(0.037, 0.078), false, TRIM),
        strip(edge(0.037, 0.078), edge(0.087, 0.087), false, chrome),
        strip(edge(0.087, 0.087), edge(0.102, 0.051), false, BLACK)
      );
    } else bar(low + 0.058, w * 1.48, 0.012, 0.066, tall ? chrome : BLACK);
  }
}

// Round the shoulder and wrap the lamps around the body. A common
// deformation keeps seams aligned. Apply the inverse transpose to normals
// so gloss follows the new curvature without smoothing hard trim edges.
function roundCorners(g, t) {
  const { position: p, normal: n } = g.attributes;
  const l = t.L / 2,
    w = t.W / 2;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const a = Math.max(0, (Math.abs(x) - l + 0.48) / 0.48);
    const b = z / w;
    const roof = Math.max(0, (y - t.belt) / (t.H - t.belt));
    // Only deform the end panels and cabin, leaving wheels and axle limits intact.
    if (y < t.r * 2.1 && Math.abs(x) < t.wb / 2 + t.r + 0.06) continue;
    const inset = 0.084 * a * a * b ** 4;
    const drop = (0.028 * a * a + 0.072 * roof ** 2) * b ** 4;
    p.setXYZ(i, x - Math.sign(x) * inset, y - drop, z);
    const nx = n.getX(i),
      ny = n.getY(i);
    const dy = ny / (1 - (0.144 * roof * b ** 4) / (t.H - t.belt));
    const dx = (nx + (dy * Math.sign(x) * 0.056 * a * b ** 4) / 0.48) / (1 - (0.168 * a * b ** 4) / 0.48);
    const dz =
      n.getZ(i) +
      ((4 * b ** 3) / w) * (Math.sign(x) * dx * 0.084 * a * a + dy * (0.028 * a * a + 0.072 * roof ** 2));
    const length = Math.hypot(dx, dy, dz) || 1;
    n.setXYZ(i, dx / length, dy / length, dz / length);
  }
}

// Local +X is forward. Separate glass panels keep their tint when the
// instanced paint color changes. The far version keeps the same silhouette.
export function buildCarModel(type, near = true, detail = false) {
  const t = CAR_TYPES[type],
    l = t.L / 2,
    w = t.W / 2;
  const paint = [],
    body = [],
    glass = [],
    front = [],
    rear = [],
    plate = [];
  const fixedWheels = [],
    doorSkins = new Set();
  const axles = [-t.wb / 2, t.wb / 2];
  const belt = t.belt,
    low = t.sill * 0.68;
  const width = (x) => w * (1 - 0.105 * Math.pow(Math.abs(x / l), 10));
  const shoulder = (x) => belt - (x > 0 ? 0.165 : 0.065) * Math.pow(Math.abs(x / l), 4);
  const roofRear = t.cab[0] * l,
    roofFront = t.cab[1] * l;
  const back = Math.max(-l + 0.04, roofRear - t.back),
    windshield = roofFront + t.shield;
  const pillar = t.box ? roofFront - 0.72 : (roofRear + roofFront) * 0.5;
  const cabin = [back, back + 0.16, pillar - 0.055, pillar + 0.055, windshield - 0.12, windshield];
  // Far cars retain the same glass, door and wheel boundaries. Fewer
  // stations are needed on the flat flanks and the rounded overhangs.
  const stations = near
    ? [...cabin, -l, -l + 0.09, -l + 0.25, 0, l - 0.25, l - 0.09, l]
    : [...cabin, -l, -l + 0.25, l - 0.25, l];
  for (const x of axles) {
    stations.push(x - t.r - 0.065, x + t.r + 0.065);
    const count = near ? 14 : 4;
    for (let i = 0; i <= count; i++) stations.push(x + (t.r + 0.049) * Math.cos((Math.PI * i) / count));
  }
  stations.sort((a, b) => a - b);
  const fender = (x) => {
    const dx = Math.abs(Math.abs(x) - t.wb / 2);
    return dx <= t.r + 0.0491 ? t.r + Math.sqrt(Math.max(0, (t.r + 0.049) ** 2 - dx ** 2)) : low;
  };

  // Close the underside between wheel wells. The open shell used to
  // cast a bright rectangular hole in the middle of the car shadow.
  body.push(box(t.L - 0.2, 0.115, t.W - 0.53, 0, low - 0.012, 0, BLACK));
  if (near) for (const axle of axles) body.push(box(0.157, 0.118, t.W - 0.36, axle, t.r, 0, BLACK));

  const roofWidth = w * (t.box ? 0.94 : 0.82);
  for (const s of [-1, 1]) {
    const line = (y, z) => stations.map((x) => [x, y(x), s * z(x)]);
    const profile = [
      [0, 0],
      [0.13, 0.022],
      [0.21, 0.008],
      [0.38, 0.013],
      [0.71, 0.022],
      [0.83, 0.017],
      [0.87, 0.021],
      [1, 0],
    ];
    const bottom = line(fender, (x) => width(x) - 0.028);
    const crease = line((x) => shoulder(x) - 0.052, width);
    const edge = line(shoulder, (x) => width(x) - 0.046);
    if (near) {
      // A rolled shoulder above a recessed sill. Share normals across
      // strips for a continuous specular highlight along each door.
      const positions = [],
        indices = [];
      const cols = stations.length;
      profile.forEach(([f, offset], row) => {
        for (let j = 0; j < cols; j++) {
          const a = bottom[j],
            b = crease[j];
          const taper = Math.min(1, Math.max(0, (b[1] - a[1]) / 0.26));
          const crown = offset * taper * Math.min(1, (l - Math.abs(a[0])) / 0.24);
          positions.push(a[0], a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2]) + s * crown);
          const k = row * cols + j;
          if (row && j) indices.push(k - cols - 1, k - cols, k, k - cols - 1, k, k - 1);
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      g.setIndex(s < 0 ? indices.reverse() : indices);
      g.computeVertexNormals();
      const skin = part(g, WHITE);
      doorSkins.add(skin);
      paint.push(skin);
    } else paint.push(strip(bottom, crease, s < 0));
    paint.push(strip(crease, edge, s < 0));
    body.push(
      strip(
        bottom,
        line(fender, (x) => width(x) - 0.23),
        s > 0,
        BLACK
      )
    );
    for (const x of axles) {
      wheel(fixedWheels, x, s * (width(x) - 0.132), t.r, s, near);
      body.push(box(t.r * 2 + 0.14, t.r * 1.5, 0.04, x, t.r * 1.36, s * (width(x) - 0.252), BLACK));
      if (near) {
        const arc = stations.filter((u) => Math.abs(x - u) < t.r + 0.05);
        const lip = (height) => arc.map((u) => [u, fender(u) + height, s * (width(u) - 0.022)]);
        if (detail && (type === 'suv' || t.bed || t.box)) {
          // Molded cladding follows the actual opening instead of a
          // vertical offset, which disappears at both spring points.
          const ring = (offset, out) =>
            Array.from({ length: 15 }, (_, j) => {
              const angle = Math.PI * (1 - j / 14);
              const radius = t.r + 0.049 + offset;
              const u = x + Math.cos(angle) * radius;
              return [u, t.r + Math.sin(angle) * radius, s * (width(u) + out)];
            });
          const inner = ring(0, -0.024),
            ridge = ring(0.012, 0.034),
            outer = ring(t.bed ? 0.072 : 0.056, 0.025);
          body.push(strip(inner, ridge, s < 0, BLACK), strip(ridge, outer, s < 0, TRIM));
          // Return the tapered arch to the side skin.
          body.push(strip(outer, ring(t.bed ? 0.079 : 0.064, -0.025), s < 0, BLACK));
        } else body.push(strip(lip(0), lip(0.031), s < 0, TRIM));
      }
    }
    if (near) body.push(box(t.wb - 2 * t.r - 0.07, 0.086, 0.062, 0, low, s * (w - 0.052), TRIM));
    // Split windscreen, side glass and roof at the actual window belt.

    const rearTop = [roofRear, t.H - 0.05, s * roofWidth],
      frontTop = [roofFront, t.H - 0.05, s * roofWidth];

    const sidePoint = (x, top) => [
      x,
      top ? t.H - 0.05 : shoulder(x),
      s * (top ? roofWidth : width(x) - 0.046),
    ];
    const upper = [
      rearTop,
      sidePoint(roofRear + 0.19, true),
      sidePoint(pillar - 0.055, true),
      sidePoint(pillar + 0.055, true),
      sidePoint(roofFront - 0.115, true),
      frontTop,
    ];
    [paint, t.box ? paint : glass, body, glass, paint].forEach((target, i) => {
      const xs = stations.filter((x) => x >= cabin[i] && x <= cabin[i + 1]);
      const base = xs.map((x) => sidePoint(x, false));
      const rim = xs.map((x) => {
        const f = (x - cabin[i]) / (cabin[i + 1] - cabin[i]);
        return upper[i].map((v, j) => v + (upper[i + 1][j] - v) * f);
      });
      const blend = (f) => base.map((p, j) => p.map((v, k) => v + (rim[j][k] - v) * f));
      if (target === glass) {
        const sill = blend(0.064),
          lintel = blend(0.89);
        body.push(strip(base, sill, s < 0, BLACK));
        if (near) {
          body.push(strip(lintel, blend(0.93), s < 0, BLACK));
          paint.push(strip(blend(0.93), rim, s < 0));
        } else paint.push(strip(lintel, rim, s < 0));
        if (detail && near) {
          // Keep a continuous curved shoulder in the side windows.
          // A fixed divider follows the rear door on the longer cabins.
          const bulge = blend(0.47).map(([x, y, z]) => [x, y, z + s * 0.021]);
          glass.push(strip(sill, bulge, s < 0), strip(bulge, lintel, s < 0));
          if (i === 1 && (type === 'wagon' || type === 'suv' || type === 'sedan')) {
            const line = (offset) =>
              [sill, bulge, lintel].map((row, k) => {
                const a = row[0],
                  b = row[row.length - 1];
                return [
                  a[0] + (b[0] - a[0]) * (0.27 + 0.038 * k) + offset,
                  a[1] + (b[1] - a[1]) * (0.27 + 0.038 * k),
                  a[2] + (b[2] - a[2]) * (0.27 + 0.038 * k) + s * 0.014,
                ];
              });
            body.push(strip(line(-0.022), line(0.022), s > 0, BLACK));
          }
          // Satin lower window channel.
          const mould = (f) => blend(f).map(([x, y, z]) => [x, y, z + s * 0.006]);
          body.push(strip(mould(0.023), mould(0.054), s < 0, t.bed ? TRIM : SILVER));
        } else glass.push(strip(sill, lintel, s < 0));
      } else target.push(strip(base, rim, s < 0, target === body ? BLACK : WHITE));
    });
    if (near && t.box) {
      const x0 = back + 0.29,
        x1 = pillar - 0.19;
      const cargo = (x, f, depth) => [
        x,
        shoulder(x) + (t.H - 0.05 - shoulder(x)) * f,
        s * ((width(x) - 0.046) * (1 - f) + roofWidth * f + depth),
      ];
      const rim = (d, depth) =>
        [
          [x0 + d, 0.17 + d],
          [x0 + 0.08 + d, 0.105 + d],
          [x1 - 0.08 - d, 0.105 + d],
          [x1 - d, 0.17 + d],
          [x1 - d, 0.75 - d],
          [x1 - 0.08 - d, 0.82 - d],
          [x0 + 0.08 + d, 0.82 - d],
          [x0 + d, 0.75 - d],
          [x0 + d, 0.17 + d],
        ].map(([x, f]) => cargo(x, f, depth));
      paint.push(
        strip(rim(0, 0.006), rim(0.028, 0.023), s < 0),
        strip(rim(0.028, 0.023), rim(0.052, 0.006), s < 0)
      );
      body.push(box(1.75, 0.033, 0.033, -0.91, belt - 0.11, s * (w + 0.016), TRIM));
    }
    if (near && (type === 'suv' || type === 'wagon' || t.box)) {
      body.push(
        box(
          roofFront - roofRear - 0.18,
          0.038,
          0.043,
          (roofRear + roofFront) * 0.5,
          t.H + 0.026,
          s * (roofWidth - 0.12),
          TRIM
        )
      );
      for (const x of [roofRear + 0.2, roofFront - 0.2])
        body.push(box(0.16, 0.08, 0.045, x, t.H - 0.025, s * (roofWidth - 0.12), TRIM));
    }
    const mirrorX = windshield - 0.24;
    body.push(box(0.14, 0.055, 0.17, mirrorX, belt + 0.045, s * w, TRIM));
    const housing = near
      ? new RoundedBoxGeometry(0.146, 0.115, 0.21, 1, 0.042)
      : new THREE.BoxGeometry(0.146, 0.115, 0.21);
    paint.push(part(housing.translate(mirrorX, belt + 0.09, s * (w + 0.098)), WHITE));
    if (near) {
      body.push(box(0.012, 0.089, 0.177, mirrorX - 0.073, belt + 0.09, s * (w + 0.098), TRIM));
      glass.push(box(0.008, 0.071, 0.155, mirrorX - 0.082, belt + 0.09, s * (w + 0.098), WHITE));
      body.push(box(0.056, 0.012, 0.125, mirrorX + 0.055, belt + 0.076, s * (w + 0.115), SILVER));
      // Folded sill and weather strip above the rocker, between arches.
      const rocker = t.wb - 2 * (t.r + 0.096);
      body.push(
        box(rocker, 0.059, 0.069, 0, low + 0.027, s * (width(0) - 0.027), TRIM),
        box(rocker - 0.07, 0.016, 0.025, 0, low + 0.062, s * (width(0) + 0.003), SILVER)
      );
      body.push(box(t.wb - 0.3, 0.026, 0.032, 0, belt - 0.028, s * (w - 0.012), TRIM));
      for (const x of [pillar + 0.19, ...(t.box ? [] : [back + 0.34])]) {
        const y = shoulder(x) - 0.125;
        body.push(
          box(0.19, 0.061, 0.023, x, y - 0.008, s * (width(x) + 0.019), BLACK),
          box(0.168, 0.034, 0.045, x, y, s * (width(x) + 0.044), SILVER)
        );
      }
    }
  }
  // Crown the roof, bonnet and deck across their width.
  const crown = near ? [-1, -0.83, 0, 0.83, 1] : [-1, 0, 1];
  const section = (x, y, rise, half) => crown.map((q) => [x, y + rise * (1 - q * q), q * half]);
  const deck = (x) => section(x, shoulder(x), 0.025, width(x) - 0.046);
  const top = (x) => section(x, t.H - 0.05, 0.05, roofWidth);
  const join = (target, a, b) => target.push(strip(a, b, false, target === body ? BLACK : WHITE));
  const panel = (a, b) => {
    const xs = stations.filter((x) => x >= a && x <= b);
    // Share normals across profile stations so clearcoat highlights flow
    // along the hood, while preserving the seams at the windscreen.
    const g = new THREE.BufferGeometry(),
      triangles = [];
    // Form the two bonnet ridges in the shell itself. They taper to
    // zero at the grille and cowl so both ends share the deck profile.
    const stamped = near && a === windshield;
    const cols = stamped ? 11 : crown.length;
    function contour(x) {
      if (!stamped) return deck(x);
      const f = (x - a) / (b - a),
        u = 0.7 - 0.15 * f;
      const rib = 0.019 * Math.sin(f * Math.PI);
      return [-1, -0.83, -u - 0.07, -u, -u + 0.095, 0, u - 0.095, u, u + 0.07, 0.83, 1].map((q) => {
        const z = Math.abs(q);
        const rise = 0.025 * (z > 0.83 ? (1 - z) * 1.83 : 1 - 0.83 * z);
        return [x, shoulder(x) + rise + (z === u ? rib : 0), q * (width(x) - 0.046)];
      });
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(xs.map(contour).flat(2), 3));
    for (let i = 1; i < xs.length; i++)
      for (let j = 0; j < cols - 1; j++) {
        const v = (i - 1) * cols + j;
        triangles.push(v, v + 1, v + cols, v + cols, v + 1, v + cols + 1);
      }
    g.setIndex(triangles);
    g.computeVertexNormals();
    paint.push(part(g, WHITE));
  };
  if (t.bed) {
    // Keep a recessed cargo floor behind the cab, with a continuous lip
    // following the pickup's curved side panels.
    const xs = stations.filter((x) => x <= back);
    const floor = belt - 0.335;
    for (const side of [-1, 1]) {
      const edge = xs.map((x) => [x, shoulder(x), side * (width(x) - 0.046)]);
      const opening = xs.map((x) => [x, shoulder(x), side * w * 0.765]);
      const inside = xs.map((x) => [x, floor, side * w * 0.765]);
      paint.push(strip(edge, opening, side < 0));
      body.push(strip(opening, inside, side < 0, TRIM));
    }
    const length = back + l;
    body.push(box(length, 0.038, t.W * 0.765, (back - l) / 2, floor, 0, TRIM));
    for (const x of [-l + 0.04, back - 0.04]) {
      const h = shoulder(x) - floor;
      body.push(box(0.085, h, t.W * 0.77, x, floor + h / 2, 0, TRIM));
      paint.push(box(0.09, 0.03, t.W * 0.77, x, shoulder(x) + 0.009, 0, WHITE));
    }
    if (near)
      for (let i = -4; i <= 4; i++)
        body.push(box(length - 0.17, 0.02, 0.064, (back - l) / 2, floor + 0.021, i * 0.14, BLACK));
  } else panel(-l, back);
  const rearAt = (f) => deck(back).map((p, j) => p.map((v, k) => v + (top(roofRear)[j][k] - v) * f));
  join(paint, rearAt(0), rearAt(0.1));
  join(body, rearAt(0.1), rearAt(0.154));
  if (detail && near && !t.box) {
    // Bow the rear glass so the reflection rolls across the hatch as
    // the camera passes a shop. Keep all perimeter stations fixed.
    const fractions = [0.154, 0.3, 0.53, 0.74, 0.884];
    const panes = fractions.map((f) =>
      rearAt(f).map(([x, y, z], j) => {
        const rise = Math.sin(((f - 0.154) / 0.73) * Math.PI) * (1 - ((j - 2) / 2) ** 2);
        return [x - 0.024 * rise, y + 0.012 * rise, z];
      })
    );
    for (let i = 1; i < panes.length; i++) join(glass, panes[i - 1], panes[i]);
  } else join(t.box ? paint : glass, rearAt(0.154), rearAt(0.884));
  join(body, rearAt(0.884), rearAt(0.94));
  join(paint, rearAt(0.94), rearAt(1));
  if (near && (type === 'suv' || type === 'wagon' || type === 'hatch')) {
    // Mount the spindle, parked blade and arm on the actual sloped
    // backlight rather than relying on one SUV-specific roof height.
    const [x, y] = rearAt(0.244)[2];
    body.push(
      part(
        new THREE.CylinderGeometry(0.035, 0.035, 0.077, 10).rotateZ(Math.PI / 2).translate(x - 0.042, y, 0),
        TRIM
      )
    );
    body.push(
      part(
        new THREE.BoxGeometry(0.023, 0.029, 0.36).rotateX(-0.106).translate(x - 0.076, y + 0.019, 0.17),
        BLACK
      )
    );
    body.push(box(0.032, 0.022, 0.438, x - 0.059, y + 0.037, 0.356, TRIM));
    body.push(box(0.105, 0.025, roofWidth * 1.94, roofRear - 0.069, t.H - 0.083, 0, BLACK));
    paint.push(box(0.17, 0.052, roofWidth * 2, roofRear - 0.052, t.H - 0.046, 0, WHITE));
    rear.push(box(0.026, 0.027, 0.49, roofRear - 0.14, t.H - 0.058, 0, [0.55, 0.009, 0.009]));
  }
  if (detail && (type === 'suv' || type === 'wagon')) {
    // Press the roof around two inset glass panels. Share every boundary
    // across paint, rubber and glass. Keep the dark insert at both LODs.
    const xs = near ? [0, 0.105, 0.126, 0.46, 0.492, 0.852, 0.874, 1] : [0, 0.12, 0.86, 1];
    const zs = near ? [-1, -0.83, -0.7, -0.666, 0, 0.666, 0.7, 0.83, 1] : [-1, -0.68, 0, 0.68, 1];
    const rows = xs.map((f) =>
      zs.map((q) => {
        const x = roofRear + f * (roofFront - roofRear);
        const z = q * roofWidth;
        // Match the straight segments across the existing windscreen seam.
        const u = Math.abs(q);
        const loss = near ? (u < 0.83 ? u * 0.83 : 0.83 * 0.83 + (u - 0.83) * 1.83) : u;
        const dome = Math.sin(f * Math.PI) * (1 - u * u);
        const inset = near && f >= 0.126 && f <= 0.852 && u <= 0.666 ? 0.009 : 0;
        return [x, t.H - 0.05 * loss + 0.022 * dome - inset, z];
      })
    );
    for (let i = 1; i < rows.length; i++)
      for (let j = 1; j < zs.length; j++) {
        const x = (xs[i] + xs[i - 1]) * 0.5,
          z = Math.abs(zs[j] + zs[j - 1]) * 0.5;
        const outer = z > 0.7 || x < 0.105 || x > 0.874;
        const seal = near && (z > 0.666 || x < 0.126 || x > 0.852 || (x > 0.46 && x < 0.492));
        join(
          outer ? paint : seal ? body : glass,
          rows[i - 1].slice(j - 1, j + 1),
          rows[i].slice(j - 1, j + 1)
        );
      }
  } else join(paint, top(roofRear), top(roofFront));
  if (near && type === 'sedan') {
    rear.push(box(0.025, 0.028, 0.38, back - 0.032, shoulder(back) + 0.05, 0, [0.52, 0.009, 0.009]));
    body.push(box(0.035, 0.055, 0.415, back - 0.009, shoulder(back) + 0.045, 0, BLACK));
  }
  const wind = (f) => top(roofFront).map((p, j) => p.map((v, k) => v + (deck(windshield)[j][k] - v) * f));
  join(paint, wind(0), wind(0.055));
  join(body, wind(0.055), wind(0.081));
  if (near) {
    // Bow the screen towards the road between its seals. Share the
    // exact edge coordinates with the A-pillars and the roof.
    const fractions = [0.081, 0.32, 0.58, 0.82, 0.92];
    const rows = fractions.map((f) =>
      wind(f).map(([x, y, z], i) => {
        const crown = Math.sin((Math.PI * (f - 0.081)) / 0.839) * (1 - ((i - 2) / 2) ** 2);
        return [x + 0.034 * crown, y + 0.019 * crown, z];
      })
    );
    const g = new THREE.BufferGeometry(),
      indices = [];
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        const k = i * 5 + j;
        indices.push(k, k + 1, k + 5, k + 5, k + 1, k + 6);
      }
    g.setAttribute('position', new THREE.Float32BufferAttribute(rows.flat(2), 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    glass.push(part(g, WHITE));
  } else join(glass, wind(0.081), wind(0.92));
  join(body, wind(0.92), wind(1));
  if (near) {
    // Blades rest on the curved lower windscreen.
    for (const side of [-1, 1]) {
      const end = wind(0.83)[2 + side],
        mid = wind(0.89)[2];
      const a = new THREE.Vector3(...mid).lerp(new THREE.Vector3(...end), 0.09);
      const b = new THREE.Vector3(...end);
      const axis = b.clone().sub(a);
      const blade = new THREE.BoxGeometry(0.018, 0.014, axis.length());
      blade.applyQuaternion(
        new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis.normalize())
      );
      const center = a.lerp(b, 0.5);
      body.push(part(blade.translate(center.x + 0.018, center.y + 0.018, center.z), BLACK));
    }
  }
  panel(windshield, l);
  if (near) {
    fascia({ t, type, l, width, shoulder, low, body, front, rear, plate, paint, detail });
  } else {
    // Far lamps and trim only need their exposed faces. Place each
    // plane at the original box face before wrapping the corners.
    const face = (s, x, y, z, width, height, color) =>
      part(new THREE.PlaneGeometry(width, height).rotateY((s * Math.PI) / 2).translate(x, y, z), color);
    for (const s of [-1, 1]) {
      const x = s * l,
        h = shoulder(x);
      paint.push(strip(section(x, low, 0, width(x) - 0.028), deck(x), s > 0));
      body.push(box(0.084, 0.099, t.W * 0.84, x, low + 0.03, 0, TRIM));
      paint.push(box(0.083, 0.052, t.W * 0.855, x, low + 0.097, 0, WHITE));
      body.push(face(s, x + s * 0.045, low + 0.194, 0, 0.55, 0.166, BLACK));
      plate.push(
        new THREE.PlaneGeometry(0.514, 0.122)
          .rotateY((s * Math.PI) / 2)
          .translate(x + s * 0.048, low + 0.194, 0)
      );
      for (const side of [-1, 1]) {
        const z = side * (width(x) - 0.213);
        body.push(face(s, x + s * 0.028, h - 0.115, z, 0.39, 0.183, TRIM));
        (s > 0 ? front : rear).push(
          face(
            s,
            x + s * 0.043,
            h - 0.107,
            z,
            0.334,
            0.112,
            s > 0 ? [0.84, 0.89, 0.96] : [0.68, 0.014, 0.018]
          )
        );
      }
    }
    body.push(face(1, l + 0.0425, shoulder(l) - 0.13, 0, 0.745, 0.175, BLACK));
  }
  const result = {};
  if (near) {
    const rolling = [];
    wheel(rolling, 0, 0, t.r, 1, true);
    const tyre = mergeGeometries(rolling).translate(0, -t.r, 0);
    rubberCoordinates(tyre, rolling);
    const chassis = mergeGeometries(body);
    roundCorners(chassis, t);
    Object.defineProperty(result, 'running', { value: { wheel: tyre, chassis, radius: t.r } });
  }
  body.push(...fixedWheels);
  for (const [name, parts] of Object.entries({ paint, glass, body, front, rear, plate }))
    result[name] = mergeGeometries(parts);
  if (near) rubberCoordinates(result.body, body);
  // Signed metric distances interpolate across the original curved skin.
  // Only the door panels carry seams. Give the hood and distant LOD a
  // constant outside value, without additional strips above the paint.
  const joints = new Float32Array(result.paint.attributes.position.count * 3).fill(10);
  let start = 0;
  for (const panel of paint) {
    const p = panel.attributes.position;
    if (doorSkins.has(panel))
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
          j = 3 * (start + i);
        joints[j] = x - pillar;
        joints[j + 1] = x - (back + 0.12);
        if (!t.box) joints[j + 2] = x - (windshield - 0.08);
      }
    start += p.count;
  }
  result.paint.setAttribute('doorJoints', new THREE.BufferAttribute(joints, 3));
  // Tint the top third of the glass more strongly, using the actual
  // belt and roof of each model. Preserve the neutral mirror glass.
  const panes = result.glass.attributes;
  for (let i = 0; i < panes.position.count; i++) {
    if (Math.abs(panes.position.getZ(i)) > w) continue;
    const f = THREE.MathUtils.smoothstep(panes.position.getY(i), belt, t.H);
    panes.color.setXYZ(i, 0.95 - 0.5 * f, 1 - 0.39 * f, 1 - 0.32 * f);
  }
  for (const geometry of Object.values(result)) roundCorners(geometry, t);
  const placement = near ? carContact(t) : null;
  if (near) result.contact = placement.contact;
  // Keep placement metadata out of the enumerable geometry groups.
  Object.defineProperty(result, 'axles', { value: placement?.axles ?? carAxles(t) });
  return result;
}

// Keep static decals and moving tyres on the same track for every mesh.
function carAxles(t) {
  return [t.wb / 2, (t.W / 2) * (1 - 0.105 * (t.wb / t.L) ** 10) - 0.132];
}

export function carContact(t) {
  const axles = carAxles(t);
  const contact = new THREE.PlaneGeometry(t.L * 1.12, t.W * 1.28)
    .rotateX(-Math.PI / 2)
    .translate(0, 0.018, 0);
  const patch = new Float32Array(contact.attributes.position.count * 2);
  for (let i = 0; i < patch.length; i += 2) patch.set(axles, i);
  contact.setAttribute('tyreCenter', new THREE.BufferAttribute(patch, 2));
  return { contact, axles };
}
