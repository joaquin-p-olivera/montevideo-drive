import * as Geo from './geometry/index.js';

// Gate normals follow pipeline/houses.py. Project from the parcel boundary
// to the first aligned curb on its street side. Reject long or oblique rays
// rather than continuing across a junction to the far side of the street.
export function drivewaySpan([x, y, , angle, width, vehicle], curbs) {
  if (!vehicle || width < 2.4 || width > 4) return null;
  const dx = Math.cos(angle),
    dy = Math.sin(angle);
  let depth = Infinity;
  for (let i = 0; i < curbs.length; i += 12) {
    const ax = curbs[i] - x,
      ay = curbs[i + 1] - y;
    const bx = curbs[i + 3] - x,
      by = curbs[i + 4] - y;
    const length = (bx - ax) * dx + (by - ay) * dy;
    if (!length || Math.abs(length) < 0.84 * Math.hypot(bx - ax, by - ay)) continue;
    const f = -(ax * dx + ay * dy) / length;
    if (f < 0 || f > 1) continue;
    const distance = (ax + f * (bx - ax)) * dy - (ay + f * (by - ay)) * dx;
    if (distance > 0) depth = Math.min(distance, depth);
  }
  return depth >= 0.65 && depth <= 7.5 ? { dx, dy, depth } : null;
}

// One nearest driveway per 2 m cell. Encode the local coordinates of the
// cell centre and the quantized tangent, so the GPU can resolve centimetres
// without a full-resolution mask. Only sidewalk and curb materials read it.
export function drivewayWear([w, h], curbs, gates = [], roadAt) {
  const nx = Math.ceil(w / 2),
    ny = Math.ceil(h / 2);
  const data = new Uint8Array(nx * ny * 4);
  const texture = new Geo.Raster(data, nx, ny);
  let accepted = 0;
  for (const gate of gates) {
    const span = drivewaySpan(gate, curbs);
    if (!span) continue;
    const [x, y, , angle, width] = gate;
    const { dx, dy, depth } = span;
    const bin = Math.round((angle / Math.PI + 1) * 128) & 255;
    const a = (bin / 128 - 1) * Math.PI,
      tx = Math.cos(a),
      ty = Math.sin(a);
    const cx = ((x + dy * depth * 0.5 + w / 2) * nx) / w,
      cy = ((y - dx * depth * 0.5 + h / 2) * ny) / h;
    for (let j = Math.max(0, Math.floor(cy) - 4); j <= Math.min(ny - 1, cy + 4); j++) {
      for (let i = Math.max(0, Math.floor(cx) - 4); i <= Math.min(nx - 1, cx + 4); i++) {
        const ex = ((i + 0.5 - cx) * w) / nx,
          ey = ((j + 0.5 - cy) * h) / ny;
        const lateral = ex * tx + ey * ty,
          along = ex * ty - ey * tx;
        if (Math.abs(lateral) > width * 0.5 + 1.65 || Math.abs(along) > depth * 0.5 + 1.65) continue;
        const k = 4 * (j * nx + i);
        if (data[k + 3] && Math.abs(data[k] - 128) < Math.abs(lateral * 32)) continue;
        // Width and depth in half-metre bins, 1..15 for each dimension.
        data[k] = Math.round(128 + 32 * lateral);
        data[k + 1] = Math.round(128 + 20 * along);
        data[k + 2] = bin;
        data[k + 3] = Math.round(width * 2) * 16 + Math.round(depth * 2);
      }
    }
    accepted++;
  }
  curbMargins(data, nx, ny, w, h, curbs, roadAt);
  texture.userData.accepted = accepted;
  texture.needsUpdate = true;
  return texture;
}

// Reuse cells outside driveways for the upper curb arris. Alpha 1 is
// reserved (even the smallest gate uses at least 5 width bins). Store the
// local normal and signed distance rather than rasterizing a 15 cm band
// into the 25 cm contact map. Driveway entries always take precedence.
function curbMargins(data, nx, ny, w, h, curbs, roadAt) {
  const sx = w / nx,
    sy = h / ny;
  for (let i = 0; i < curbs.length; i += 12) {
    const ax = curbs[i] + w / 2,
      ay = curbs[i + 1] + h / 2;
    const bx = curbs[i + 3] + w / 2,
      by = curbs[i + 4] + h / 2;
    const dx = bx - ax,
      dy = by - ay,
      len = Math.hypot(dx, dy);
    if (len < 0.25) continue;
    const tx = dx / len,
      ty = dy / len;
    // Sidewalk polygons also close at the lot boundary. Confirm one
    // side actually meets road triangles before drawing a concrete lip.
    if (roadAt) {
      const x = (ax + bx - w) / 2,
        y = (ay + by - h) / 2;
      if (
        !Number.isFinite(roadAt(x + 0.35 * ty, y - 0.35 * tx)) &&
        !Number.isFinite(roadAt(x - 0.35 * ty, y + 0.35 * tx))
      )
        continue;
    }
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - 0.25) / sx));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - 0.25) / sy));
    const i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx) + 0.25) / sx));
    const j1 = Math.min(ny - 1, Math.floor((Math.max(ay, by) + 0.25) / sy));
    for (let y = j0; y <= j1; y++)
      for (let x = i0; x <= i1; x++) {
        const k = (y * nx + x) * 4;
        if (data[k + 3] > 1) continue;
        const ex = (x + 0.5) * sx - ax,
          ey = (y + 0.5) * sy - ay;
        const offset = ey * tx - ex * ty;
        const along = ex * tx + ey * ty;
        if (along < -0.85 || along > len + 0.85 || Math.abs(offset) > 1.72) continue;
        if (data[k + 3] && Math.abs(data[k + 2] - 128) <= Math.abs(offset) * 72) continue;
        data[k] = Math.round(128 - 127 * ty);
        data[k + 1] = Math.round(128 + 127 * tx);
        data[k + 2] = Math.round(128 + 72 * offset);
        data[k + 3] = 1;
      }
  }
}
