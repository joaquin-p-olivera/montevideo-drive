// Only actual opaque wall triangles can block an actor. A building's
// bounding box would fill in doorways, alleys and gaps between buildings.
function face(a, b, c) {
  const u = b.x - a.x,
    v = b.y - a.y,
    w = b.z - a.z;
  const i = c.x - a.x,
    j = c.y - a.y,
    k = c.z - a.z;
  const x = v * k - w * j,
    y = w * i - u * k,
    z = u * j - v * i;
  return { x, y, z, d: -(a.x * x + a.y * y + a.z * z) };
}

function distance(p, v) {
  return p.x * v.x + p.y * v.y + p.z * v.z + p.d;
}

export function wallFaces({ positions: p, indices }) {
  const point = (i) => ({ x: p[i * 3], y: p[i * 3 + 1], z: p[i * 3 + 2] });
  const faces = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = point(indices[i]),
      b = point(indices[i + 1]),
      c = point(indices[i + 2]);
    const wall = face(a, b, c);
    const size = wall.x ** 2 + wall.z ** 2;
    if (size < 10000 || wall.y ** 2 > size * 0.01) continue;
    faces.push({ a, b, c, wall, size });
  }
  return faces.sort((a, b) => b.size - a.size).slice(0, 6);
}

// The half space beyond the wall and the three planes through the eye
// form a convex cone. Require the entire padded box inside every plane.
export function cone({ a, b, c, wall, size }, eye) {
  const side = distance(wall, eye);
  if (side * side < size) return null;
  const sign = Math.sign(side);
  const planes = [wall, face(eye, a, b), face(eye, b, c), face(eye, c, a)];
  return { sign, planes };
}

export function hidden(cones, x, y, z, w, h, d) {
  outer: for (const { sign, planes } of cones) {
    for (const p of planes) {
      const far = sign * (p.x * x + p.y * y + p.z * z + p.d);
      const radius = Math.abs(p.x) * w + Math.abs(p.y) * h + Math.abs(p.z) * d;
      if (!(far < -radius)) continue outer;
    }
    return true;
  }
  return false;
}

export function blockers(tiles, eye, planes) {
  const cones = [];
  for (const { mesh, faces } of tiles) {
    if (!mesh?.isEnabled() || !mesh.isVisible || !mesh.isInFrustum(planes)) continue;
    const mat = mesh.material;
    if (!mat || mat.backFaceCulling || mat.needAlphaBlending() || mat.needAlphaTesting()) continue;
    if (!mesh.subMeshes[0]?.effect?.isReady()) continue;
    for (const tri of faces) {
      // Reject near-plane crossings and limit CPU work to local walls.
      const { a, b, c } = tri;
      if (Math.abs(a.x - eye.x) > 60 || Math.abs(a.z - eye.z) > 60) continue;
      const near = planes[0];
      if (near.dotCoordinate(a) < 1 || near.dotCoordinate(b) < 1 || near.dotCoordinate(c) < 1) continue;
      const volume = cone(tri, eye);
      if (volume) cones.push(volume);
      if (cones.length === 8) return cones;
    }
  }
  return cones;
}
