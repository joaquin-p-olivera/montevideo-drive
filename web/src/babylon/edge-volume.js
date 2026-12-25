import { paint } from './surface-data.js';

const concrete = paint(0x908878),
  zinc = paint(0xa8a598),
  joint = paint(0x454340);
const seal = paint(0x363b3c),
  anodized = paint(0x817c72);

// A strip runs from left to right with the exterior on its left.
// Use its top endpoints so stepped roofs retain their surveyed outline.
export function parapet(face, a, b) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    length = Math.hypot(dx, dy);
  if (length < 3.6 || Math.abs(b[2] - a[2]) > 0.055) return false;
  const v = (s, d, z) => [
    a[0] + (dx * s - dy * d) / length,
    a[1] + (dy * s + dx * d) / length,
    a[2] + ((b[2] - a[2]) * s) / length + z,
    s,
    d + z,
  ];
  const left = 0.18,
    right = length - 0.18;
  // Seal both exposed ends. Corner strips are shortened to keep caps
  // from sharing a coplanar quad where adjacent survey edges meet.
  const profile = [
    [-0.14, -0.032],
    [-0.14, 0.165],
    [-0.17, 0.165],
    [-0.17, 0.206],
    [0.048, 0.206],
    [0.048, 0.158],
    [0.012, 0.158],
    [0.012, -0.032],
  ];
  for (let i = 1; i < profile.length; i++) {
    const p = profile[i - 1],
      q = profile[i];
    face(
      'trim',
      i === 4 ? zinc : i === 7 ? concrete : joint,
      v(left, ...p),
      v(left, ...q),
      v(right, ...q),
      v(right, ...p)
    );
  }
  for (const s of [left, right]) {
    const end = (d, f, z, h, color) => {
      const points = [v(s, d, z), v(s, d, h), v(s, f, h), v(s, f, z)];
      face('trim', color, ...(s === left ? points : points.reverse()));
    };
    end(-0.14, 0.012, -0.032, 0.165, concrete);
    end(-0.17, 0.048, 0.165, 0.206, zinc);
  }
  for (let s = 2.4; s < right - 0.15; s += 2.4)
    face(
      'trim',
      joint,
      v(s, -0.17, 0.211),
      v(s + 0.024, -0.17, 0.211),
      v(s + 0.024, 0.048, 0.211),
      v(s, 0.048, 0.211)
    );
  return true;
}

// A pair of sliding sashes occupies the existing aperture. Only add the
// visible returns, reusing the pane, sill and header as the back planes.
export function sash(face, vertex, s, t, z, h, depth) {
  const mid = (s + t) / 2;
  for (const x of [s + 0.041, mid - 0.028, mid + 0.028, t - 0.041]) {
    const side = x < mid ? 1 : -1;
    const at = (u, y, d) => vertex(u, y, depth + d);
    const end = x + side * 0.026;
    face('trim', seal, at(x, z, 0.006), at(x, h, 0.006), at(x, h, 0.086), at(x, z, 0.086));
    face('trim', anodized, at(x, z, 0.086), at(x, h, 0.086), at(end, h, 0.086), at(end, z, 0.086));
  }
  face(
    'trim',
    seal,
    vertex(s, z + 0.051, depth + 0.005),
    vertex(t, z + 0.051, depth + 0.005),
    vertex(t, z + 0.051, depth + 0.09),
    vertex(s, z + 0.051, depth + 0.09)
  );
  face(
    'trim',
    anodized,
    vertex(s, z, depth + 0.09),
    vertex(s, z + 0.051, depth + 0.09),
    vertex(t, z + 0.051, depth + 0.09),
    vertex(t, z, depth + 0.09)
  );
}

// Cantilevered slab, sloped drip edge and a dark underside. Keep the
// wall-facing edge open against the pier and close both visible ends.
export function ledge(face, vertex, left, right, height, projection) {
  const profile = [
    [0, 0.135],
    [projection, 0.112],
    [projection, 0],
    [0, 0],
  ];
  const at = (s, [d, z]) => vertex(s, height + z, d);
  for (const [i, color] of [zinc, concrete, joint].entries()) {
    const a = profile[i],
      b = profile[i + 1];
    face('trim', color, at(left, b), at(left, a), at(right, a), at(right, b));
  }
  face('trim', concrete, ...profile.map((p) => at(left, p)));
  face('trim', concrete, ...profile.map((p) => at(right, p)).reverse());
}
