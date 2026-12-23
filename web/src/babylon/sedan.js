import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { paint } from './surface-data.js';
import { transform, ringSurface, cylinder, cushion, segmentMatrix } from './primitives.js';
import { CAR_TYPES } from '../carmodels.js';

// Cut the three signed joint fields in the GLB at zero. The resulting
// polylines follow the curved door skins and terminate at wheel openings.
export function panelGaps(geometry) {
  const { position: p, normal: n, doorJoints: j } = geometry.attributes;
  const idx = geometry.index.array;
  const segments = [];
  for (let k = 0; k < idx.length; k += 3) {
    if (j.getX(idx[k]) === 10) continue;
    for (let channel = 0; channel < 3; channel++) {
      const hits = [];
      for (let edge = 0; edge < 3; edge++) {
        const a = idx[k + edge],
          b = idx[k + ((edge + 1) % 3)];
        const u = j.getComponent(a, channel),
          v = j.getComponent(b, channel);
        if (u < 0 === v < 0) continue;

        const blend = (attr) =>
          Vector3.Lerp(
            Vector3.FromArray(attr.array, a * 3),
            Vector3.FromArray(attr.array, b * 3),
            u / (u - v)
          );
        hits.push(blend(p).addInPlace(blend(n).scaleInPlace(0.001)));
      }
      if (hits.length === 2 && Vector3.DistanceSquared(hits[0], hits[1]) > 1e-10) segments.push(hits);
    }
  }
  return segments;
}

export function sedan(model, add, m, moving = false, shape = 'sedan') {
  const size = CAR_TYPES[shape];
  const van = shape === 'van';
  // Match the seat line and dashboard to the belt and windshield of the
  // selected body. Never rescale the chassis, seams, wheel centres or plate.
  const put = (kind, g, color) => {
    if (kind === 'cabin' && shape !== 'sedan') {
      transform(
        g,
        Matrix.Scaling(size.L / 4.45, 1, size.W / 1.74).setTranslationFromFloats(
          van ? 0.34 : 0,
          size.belt - 0.93,
          0
        )
      );
    }
    add(kind, g, m, paint(color));
  };
  const pad = (x, y, z, w, h, d, r, color, tilt = 0) =>
    put(
      'cabin',
      transform(cushion(w, h, d, r), Matrix.RotationZ(tilt).setTranslationFromFloats(x, y, z)),
      color
    );
  const ring = (x, y, z, r, t, color, kind = 'alloy') =>
    put(kind, transform(ringSurface(r, t, 6, 64), Matrix.Translation(x, y, z)), color);
  for (const [a, b] of panelGaps(model.paint)) {
    put('seals', transform(cylinder(0.0034, 1, 5, false), segmentMatrix(a, b)), 0x18232a);
  }
  const [wheelbase, track] = model.axles,
    r = model.running.radius;
  for (const side of [-1, 1]) {
    // Contours behind the glass give real parallax, including the gap
    // between the headrests and the pillars.
    const z = side * 0.38;
    pad(0.08, 0.777, z, 0.185, 0.65, 0.51, 0.072, 0x302f2c, 0.18);
    pad(0.01, 1.16, z, 0.165, 0.218, 0.284, 0.068, 0x454442, 0.12);
    if (!van) pad(-0.87, 1.08, z, 0.18, 0.18, 0.27, 0.057, 0x383737, 0.12);
    pad(0.19, 0.48, z, 0.52, 0.16, 0.49, 0.053, 0x282b30);
    for (const x of [-wheelbase, wheelbase]) {
      if (moving) continue; // Wheel details follow the hubs below.
      const oz = side * track;
      for (const [scale, depth] of [
        [0.875, 0.1005],
        [0.842, 0.102],
        [0.781, 0.098],
      ])
        ring(x, r, oz + side * depth, r * scale, 0.00185, 0x292b2d, 'rubber');
      ring(x, r, oz + side * 0.091, r * 0.682, 0.0048, 0xc6cfd5);
      ring(x, r, oz + side * 0.101, r * 0.086, 0.0026, 0xbac4cc);
      for (let i = 0; i < 5; i++) {
        const a = (i * 2 * Math.PI) / 5;
        put(
          'alloy',
          transform(
            cylinder(0.007, 0.009, 6),
            Matrix.RotationX(Math.PI / 2).setTranslationFromFloats(
              x + Math.cos(a) * r * 0.137,
              r + Math.sin(a) * r * 0.137,
              oz + side * 0.103
            )
          ),
          0xb2b2b2
        );
      }
      put(
        'caliper',
        transform(cushion(0.059, 0.155, 0.046, 0.015), Matrix.Translation(x - 0.14, r, oz + side * 0.05)),
        0x8c3024
      );
    }
    pad(-0.04, 0.64, side * 0.711, 2.16, 0.46, 0.071, 0.03, 0x1f2324);
  }
  if (moving) {
    ring(0, 0, 0.091, r * 0.682, 0.0048, 0xc6cfd5, 'hub');
    for (let i = 0; i < 5; i++) {
      const a = (i * 2 * Math.PI) / 5;
      put(
        'hub',
        transform(
          cylinder(0.007, 0.009, 6),
          Matrix.RotationX(Math.PI / 2).setTranslationFromFloats(
            Math.cos(a) * r * 0.137,
            Math.sin(a) * r * 0.137,
            0.103
          )
        ),
        0xb2b2b2
      );
    }
  }
  if (van) pad(-0.43, 1.05, 0, 0.05, 1.14, 1.48, 0.018, 0x434747);
  else pad(-0.92, 0.714, 0, 0.205, 0.64, 1.35, 0.09, 0x292629, 0.22);
  pad(0.866, 0.797, 0, 0.43, 0.16, 1.342, 0.065, 0x1b1d22);
  if (!van) pad(-1.32, 0.912, 0, 0.8, 0.071, 1.422, 0.023, 0x222324);
  put(
    'cabin',
    transform(
      ringSurface(0.163, 0.019, 8, 32),
      Matrix.RotationY(Math.PI / 2)
        .multiply(Matrix.RotationZ(-0.43))
        .setTranslationFromFloats(0.503, 0.902, -0.382)
    ),
    0x18191a
  );
  pad(0.507, 0.9, -0.382, 0.084, 0.114, 0.18, 0.038, 0x262725);
  pad(
    shape === 'sedan' ? 0.543 : 0.48,
    shape === 'hatch' ? 1.23 : 1.276,
    0,
    0.05,
    0.065,
    0.213,
    0.02,
    0x1c2025
  );
}

export function carFinish(mat, kind) {
  switch (kind) {
    case 'car-paint':
      mat.albedoColor.set(0.19, 0.34, 0.47);
      mat.roughness = 0.26;
      mat.metallic = 0.69;
      mat.clearCoat.intensity = 0.85;
      mat.clearCoat.roughness = 0.095;
      break;
    case 'car-glass':
      mat.albedoColor.set(0.041, 0.082, 0.103);
      mat.metallic = 0.28;
      mat.roughness = 0.095;
      mat.alpha = 0.68;
      mat.backFaceCulling = true;
      mat.needDepthPrePass = true;
      break;
    case 'car-front':
    case 'car-rear':
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.roughness = 0.11;
      mat.emissiveColor.set(0.115, 0.104, 0.095);
      if (kind === 'car-rear') mat.emissiveColor.set(0.15, 0.004, 0.002);
      break;
    case 'alloy':
      mat.roughness = 0.22;
      mat.metallic = 0.82;
      break;
  }
}
