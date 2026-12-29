import { hidden } from './occlusion.js';

// Traffic matrices are world transforms in the original survey frame.
// Test a conservative world AABB, including rotations, scale and off-centre
// parts. Keep geometry that can contribute to the directional shadow map.
export function instanceView() {
  let planes, light, cones;
  let candidates = 0,
    rejected = 0,
    occluded = 0;
  function begin(cameraPlanes, sunMatrix, walls) {
    cones = walls;
    planes = cameraPlanes;
    light = sunMatrix;
    candidates = rejected = occluded = 0;
  }
  function skip(m, i, bounds, casts) {
    if (!planes) return false;
    candidates++;
    const x = m[i + 12] + 116,
      y = m[i + 13] - 15,
      z = m[i + 14] + 188;
    const { a, b, c } = bounds;
    // One metre of slack covers projection jitter and small vertex offsets.
    const w = 1 + Math.abs(m[i]) * a + Math.abs(m[i + 4]) * b + Math.abs(m[i + 8]) * c;
    const h = 1 + Math.abs(m[i + 1]) * a + Math.abs(m[i + 5]) * b + Math.abs(m[i + 9]) * c;
    const d = 1 + Math.abs(m[i + 2]) * a + Math.abs(m[i + 6]) * b + Math.abs(m[i + 10]) * c;
    let outside = false;
    for (const plane of planes) {
      const n = plane.normal;
      const far = n.x * x + n.y * y + n.z * z + plane.d;
      if (far >= -(Math.abs(n.x) * w + Math.abs(n.y) * h + Math.abs(n.z) * d)) continue;
      outside = true;
      break;
    }
    if (!outside && !cones?.length) return false;
    if (casts) {
      if (!light || light[3] || light[7] || light[11] || light[15] !== 1) return false;
      if (!outsideSun(light, x, y, z, w, h, d)) return false;
    }
    if (!outside) {
      if (!hidden(cones, x, y, z, w, h, d)) return false;
      occluded++;
    }
    rejected++;
    return true;
  }
  return { begin, skip, stats: () => ({ candidates, rejected, occluded }) };
}

function outsideSun(m, x, y, z, w, h, d) {
  // Ignore light-space depth and leave a border for shadow filtering.
  for (let i = 0; i < 2; i++) {
    const center = m[i] * x + m[i + 4] * y + m[i + 8] * z + m[i + 12];
    const size = Math.abs(m[i]) * w + Math.abs(m[i + 4]) * h + Math.abs(m[i + 8]) * d;
    if (Math.abs(center) > 1.02 + size) return true;
  }
  return false;
}

export function extent(positions) {
  let a = 0,
    b = 0,
    c = 0;
  for (let i = 0; i < positions.length; i += 3) {
    a = Math.max(a, Math.abs(positions[i]));
    b = Math.max(b, Math.abs(positions[i + 1]));
    c = Math.max(c, Math.abs(positions[i + 2]));
  }
  return { a, b, c };
}
