import { Matrix } from '@babylonjs/core/Maths/math.vector.js';
import { Frustum } from '@babylonjs/core/Maths/math.frustum.js';
import { hidden } from './occlusion.js';

// MirrorTexture reflects world positions before the camera transform.
// Keep both sets of planes live when the wet road and a shop are visible.
export function reflectionViews() {
  const reflection = Matrix.Identity(),
    projected = Matrix.Identity();
  const pool = [Frustum.GetPlanes(projected), Frustum.GetPlanes(projected)];
  const views = [];
  function add(plane, camera) {
    if (!plane) return;
    Matrix.ReflectionToRef(plane, reflection);
    reflection.multiplyToRef(camera, projected);
    const planes = pool[views.length];
    Frustum.GetPlanesToRef(projected, planes);
    views.push(planes);
  }
  return (camera, road, shop) => {
    views.length = 0;
    add(road, camera);
    add(shop, camera);
    return views;
  };
}

function outsideView(planes, x, y, z, w, h, d) {
  for (const plane of planes) {
    const n = plane.normal;
    const far = n.x * x + n.y * y + n.z * z + plane.d;
    if (far < -(Math.abs(n.x) * w + Math.abs(n.y) * h + Math.abs(n.z) * d)) return true;
  }
  return false;
}

// Traffic matrices are world transforms in the original survey frame.
// Test a conservative world AABB, including rotations, scale and off-centre
// parts. Keep geometry that can contribute to the directional shadow map.
export function instanceView() {
  let planes, light, cones, receivers, mirrors;
  let candidates = 0,
    rejected = 0,
    occluded = 0;
  function begin(cameraPlanes, sunMatrix, walls, shadowPlanes, reflected) {
    mirrors = reflected;
    receivers = shadowPlanes ?? cameraPlanes;
    cones = walls;
    planes = cameraPlanes;
    light = sunMatrix;
    candidates = rejected = occluded = 0;
  }
  function skip(m, i, bounds, casts, world = false) {
    if (!planes) return false;
    candidates++;
    const { cx = 0, cy = 0, cz = 0 } = bounds;
    const x = m[i + 12] + (world ? 0 : 116) + m[i] * cx + m[i + 4] * cy + m[i + 8] * cz,
      y = m[i + 13] - (world ? 0 : 15) + m[i + 1] * cx + m[i + 5] * cy + m[i + 9] * cz,
      z = m[i + 14] + (world ? 0 : 188) + m[i + 2] * cx + m[i + 6] * cy + m[i + 10] * cz;
    const { a, b, c } = bounds;
    // One metre of slack covers projection jitter and small vertex offsets.
    const w = 1 + Math.abs(m[i]) * a + Math.abs(m[i + 4]) * b + Math.abs(m[i + 8]) * c;
    const h = 1 + Math.abs(m[i + 1]) * a + Math.abs(m[i + 5]) * b + Math.abs(m[i + 9]) * c;
    const d = 1 + Math.abs(m[i + 2]) * a + Math.abs(m[i + 6]) * b + Math.abs(m[i + 10]) * c;
    const outside = outsideView(planes, x, y, z, w, h, d);
    if (!outside && !cones?.length) return false;
    // Main-camera occluders are not valid for reflections.
    if (mirrors)
      for (const other of mirrors) {
        if (!outsideView(other, x, y, z, w, h, d)) return false;
      }
    if (casts) {
      if (light?.direction) {
        // Babylon fits cascades only when binding the shadow target, after
        // actor submission. Previous-frame matrices are unsafe on a turn.
        if (!outsideSweep(receivers, light, x, y, z, w, h, d, mirrors)) return false;
      } else {
        if (!light || light[3] || light[7] || light[11] || light[15] !== 1) return false;
        if (!outsideSun(light, x, y, z, w, h, d)) return false;
      }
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

// Intersect the swept box with each camera half-space along the direction
// of sunlight. Only disjoint intervals prove that no visible receiver can
// be reached. Include a filter border and the whole final cascade blend.
export function outsideSweep(planes, light, x, y, z, w, h, d, mirrors) {
  if (!missesReceivers(planes, light, x, y, z, w, h, d)) return false;
  if (mirrors)
    for (const other of mirrors) {
      if (!missesReceivers(other, light, x, y, z, w, h, d)) return false;
    }
  return true;
}
function missesReceivers(planes, light, x, y, z, w, h, d) {
  const ray = light.direction;
  let first = 0,
    last = Infinity;
  for (const plane of planes) {
    const n = plane.normal;
    const support = Math.abs(n.x) * w + Math.abs(n.y) * h + Math.abs(n.z) * d;
    const margin = n.x * x + n.y * y + n.z * z + plane.d + support + 4;
    const rate = n.x * ray.x + n.y * ray.y + n.z * ray.z;
    if (!Number.isFinite(rate) || !Number.isFinite(margin)) return false;
    if (rate > 0) first = Math.max(first, -margin / rate);
    else if (rate < 0) last = Math.min(last, -margin / rate);
    else if (margin < 0) return true;
    if (first > last) return true;
  }
  return false;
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

// Surveyed floors have a translation-only instance transform. Their
// vertices can be hundreds of metres from the prototype origin.
export function localBox(mesh) {
  const { center, extendSize } = mesh.getBoundingInfo().boundingBox;
  return { cx: center.x, cy: center.y, cz: center.z, a: extendSize.x, b: extendSize.y, c: extendSize.z };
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
