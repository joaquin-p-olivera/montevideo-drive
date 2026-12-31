import { VertexBuffer, VertexData } from '@babylonjs/core';

const broken = (damage, zone) => damage.zones[zone] >= 0.58;
const fade = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => fade(x) ** 2 * (3 - 2 * fade(x));

// All parts use the same continuous field in the undeformed body frame,
// including door linings, reflectors and the trim around the bonnet.
export function deform(rest, out, damage, signal = false, taxi = false) {
  let changed = false;
  for (let i = 0; i < rest.length; i += 3) {
    const x = rest[i],
      y = rest[i + 1],
      z = rest[i + 2];
    let dx = 0,
      dy = 0,
      dz = 0;
    for (const hit of damage.contacts) {
      const { nx, nz, radius, depth } = hit;
      if (hit.face === 'left' || hit.face === 'right') {
        if (z * hit.z <= 0 || Math.abs(z) < 0.48 || y > 1.14) continue;
        const u = (x - hit.x) / radius;
        const h = (y - 0.6) / (0.22 + 0.26 * depth);
        const bowl = 1 - smooth(u * u + h * h);
        if (!bowl) continue;
        const skin = smooth((Math.abs(z) - 0.48) / 0.31);
        const crease = 1 - smooth(Math.abs(y - 0.6 - 0.12 * u * Math.sign(hit.x)) / 0.09);
        const push = depth * skin * bowl * (0.132 + 0.046 * crease);
        dz -= push * nz;
        dx -= push * nx;
        dy -= push * (0.09 + u * 0.07);
      } else {
        if (x * hit.x <= 0 || Math.abs(x) < 1.16 || y > 1.2) continue;
        const sign = Math.sign(x);
        const along = Math.abs(x);
        // The wide, sparse registration plate and its backing must travel
        // together. Blend into the crushed corner outside the plate bezel.
        const free = smooth((Math.abs(z) - 0.274) / 0.235);
        const across = (z * free - hit.z) / radius;
        const footprint = 1 - smooth(Math.abs(across));
        const end = smooth((along - 1.16) / 0.78);
        const pressure = footprint * depth * end * (1 - smooth((y - 0.86) / 0.34));
        if (!pressure) continue;
        const bumper = (1 - smooth((y - 0.36) / 0.2)) * free;
        // The C-Elysée lens rises to 833 mm, above the GT's bonnet.
        // Keep its reflector bucket out of the sheet-metal fold.
        const edge = sign < 0 ? (taxi ? 0.93 : 0.86) : taxi ? 0.833 : 0.6;
        const hood = smooth((y - edge) / (taxi ? 0.085 : 0.17)) * (1 - smooth((y - 0.94) / 0.23));
        // A single diagonal fold walks back from the contact patch. Keep
        // the lens and its lip together while the low plastic skirt rolls down.
        const ridge = along - (2.02 - 0.22 * depth + 0.2 * across * Math.sign(hit.z));
        const buckle = 1 - smooth(Math.abs(ridge) / 0.29);
        dx -= pressure * (nx * (0.22 - 0.067 * bumper) + sign * hood * 0.029);
        dy += pressure * (hood * (0.046 + 0.127 * buckle) - 0.076 * bumper - 0.018);
        dz -= pressure * (0.145 * nz + Math.sign(hit.z) * (0.036 - 0.075 * bumper));
      }
    }
    out[i] = x + Math.max(-0.32, Math.min(0.32, dx));
    out[i + 1] = y + Math.max(-0.12, Math.min(0.18, dy));
    out[i + 2] = z + Math.max(-0.21, Math.min(0.21, dz));
    if (signal && broken(damage, (x > 0 ? 0 : 2) + Number(z > 0))) out[i] = out[i + 1] = out[i + 2] = 0;
    if (out[i] !== x || out[i + 1] !== y || out[i + 2] !== z) changed = true;
  }
  return changed;
}

// Rotate the authored shading normal by the change of the indexed surface
// normal. Never weld vertices across hard edges, paint seams or UV islands.
function reorient(panel) {
  const { out, indices, original, basis, normals } = panel;
  VertexData.ComputeNormals(out, indices, normals);
  for (let i = 0; i < normals.length; i += 3) {
    const ax = basis[i],
      ay = basis[i + 1],
      az = basis[i + 2];
    const bx = normals[i],
      by = normals[i + 1],
      bz = normals[i + 2];
    const x = original[i],
      y = original[i + 1],
      z = original[i + 2];
    const dot = ax * bx + ay * by + az * bz;
    const u = ay * bz - az * by,
      v = az * bx - ax * bz,
      w = ax * by - ay * bx;
    if (dot > 0.9999999 || dot < -0.99999 || u * u + v * v + w * w < 1e-12) {
      normals[i] = x;
      normals[i + 1] = y;
      normals[i + 2] = z;
      continue;
    }
    const k = (u * x + v * y + w * z) / (1 + dot);
    normals[i] = dot * x + v * z - w * y + k * u;
    normals[i + 1] = dot * y + w * x - u * z + k * v;
    normals[i + 2] = dot * z + u * y - v * x + k * w;
  }
}

function capture(mesh) {
  const rest = new Float32Array(mesh.getVerticesData(VertexBuffer.PositionKind));
  return { mesh, rest, out: rest.slice(), signal: mesh.name.endsWith('indicator') };
}

function prepare(panel) {
  const { mesh, rest, out } = panel;
  mesh.setVerticesData(VertexBuffer.PositionKind, out, true);
  const source = mesh.getVerticesData(VertexBuffer.NormalKind);
  const indices = mesh.getIndices();
  if (source && indices?.length && !panel.signal) {
    const original = new Float32Array(source);
    const basis = original.slice(),
      normals = original.slice();
    VertexData.ComputeNormals(rest, indices, basis);
    mesh.setVerticesData(VertexBuffer.NormalKind, normals, true);
    Object.assign(panel, { original, normals, basis, indices });
  }
  panel.ready = true;
}

function collect(shell) {
  return shell
    .getChildMeshes()
    .filter(
      (m) =>
        !m.isAnInstance &&
        m.isVerticesDataPresent(VertexBuffer.PositionKind) &&
        (m.parent === shell || m.parent.name.startsWith('C-Elysée hinge ')) &&
        !/steering wheel/.test(m.name)
    )
    .map(capture);
}

// A second hit can change mechanical damage without deepening an already
// saturated dent. Compare only the ordered inputs to deform, including
// indicator breakage, before rebuilding normals and uploading every panel.
const contactFields = ['face', 'x', 'z', 'nx', 'nz', 'depth', 'radius'];
function sameShape(a, b) {
  if (!a || !b || a.contacts.length !== b.contacts.length) return false;
  for (let i = 0; i < 4; i++) {
    if (broken(a, i) !== broken(b, i)) return false;
  }
  for (let i = 0; i < a.contacts.length; i++) {
    const p = a.contacts[i],
      q = b.contacts[i];
    if (p === q) continue;
    for (const field of contactFields) if (p[field] !== q[field]) return false;
  }
  return true;
}

// During hero assembly convert the same buffers that a crash would otherwise
// replace mid-frame. Keep the lazy path for the rest of the fleet.
export function crumple(shell, taxi = false, preload = false) {
  let previous, panels;
  if (preload) {
    panels = collect(shell);
    for (const panel of panels) prepare(panel);
  }
  return (damage) => {
    if (previous === damage) return;
    const unchanged = sameShape(previous, damage);
    previous = damage;
    if (unchanged) return;
    panels ??= collect(shell);
    for (const panel of panels) {
      const { mesh, rest, out, signal } = panel;
      const changed = damage && deform(rest, out, damage, signal, taxi);
      if (!changed && !panel.bent) continue;
      if (!changed) out.set(rest);
      if (!panel.ready) prepare(panel);
      panel.bent = changed;
      if (panel.normals) {
        if (changed) reorient(panel);
        else panel.normals.set(panel.original);
        mesh.updateVerticesData(VertexBuffer.NormalKind, panel.normals);
      }
      mesh.updateVerticesData(VertexBuffer.PositionKind, out, true);
    }
  };
}
