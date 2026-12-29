import { Mesh, TransformNode, Vector3, VertexData } from '@babylonjs/core';

// Triangle islands of the licensed, baked elysee-taxi.glb, in material order.
// Positive side = driver's left (-Z), negative = right. The mirror housing,
// outside handle, window gasket and brightwork travel with their panel.
const islands = {
  Paint: [9688, [7579, 8161, 3004, 3147, 9420, 9485], [6995, 7578, 3148, 3290, 9552, 9617]],
  Trim: [2661, [1187, 1293, 578, 782], [1294, 1400, 474, 577, 783, 884]],
  Chrome: [970, [193, 231], [154, 192]],
  Glass: [772, [429, 597], [598, 767]],
  Cabin: [2568, [216, 323], [972, 1079]],
};
const pillar = -0.215;
export const hingeX = 0.824,
  hingeZ = 0.793;
export function hinges(scene, shell) {
  return [1, -1].map((side) => {
    const hinge = new TransformNode('C-Elysée hinge ' + side, scene);
    hinge.parent = shell;
    hinge.setPivotPoint(new Vector3(hingeX, 0, -side * hingeZ));
    return hinge;
  });
}

function inside(i, ranges) {
  for (let n = 0; n < ranges.length; n += 2) if (i >= ranges[n] && i <= ranges[n + 1]) return true;
  return false;
}

// Reuse indexed vertices within each rigid part. Only the original continuous
// side glass and the inner liner need new edges where they cross the B pillar.
function piece(source) {
  const out = new VertexData();
  const channels = [
    ['positions', 3],
    ['normals', 3],
    ['colors', 4],
  ];
  if (source.uvs) channels.push(['uvs', 2]);
  for (const [key] of channels) out[key] = [];
  out.indices = [];
  const cache = new Map();
  function vertex(a, b = a, t = 0) {
    if (a === b && cache.has(a)) return cache.get(a);
    const index = out.positions.length / 3;
    for (const [key, size] of channels) {
      const values = source[key];
      for (let k = 0; k < size; k++) {
        const u = values[size * a + k],
          v = values[size * b + k];
        out[key].push(u + (v - u) * t);
      }
    }
    if (a === b) cache.set(a, index);
    return index;
  }
  function add(tri, sign = 0) {
    if (!sign) {
      for (const a of tri) out.indices.push(vertex(a));
      return;
    }
    const polygon = [];
    for (let i = 0; i < 3; i++) {
      const a = tri[i],
        b = tri[(i + 1) % 3];
      const u = sign * (source.positions[3 * a] - pillar),
        v = sign * (source.positions[3 * b] - pillar);
      if (u >= 0) polygon.push(vertex(a));
      if (u * v < 0) polygon.push(vertex(a, b, u / (u - v)));
    }
    for (let i = 2; i < polygon.length; i++) out.indices.push(polygon[0], polygon[i - 1], polygon[i]);
  }
  return { add, out };
}

// Close the exposed cut through the liner and give the inside hand a
// recessed grip. Batch the return, belt rail and pull into the cabin draw.
function trim(data, side) {
  function box(x, y, z, width, height, depth, shade) {
    const v = VertexData.CreateBox({ width, height, depth });
    const start = data.positions.length / 3;
    for (let i = 0; i < v.positions.length; i += 3) {
      data.positions.push(v.positions[i] + x, v.positions[i + 1] + y, v.positions[i + 2] - side * z);
      data.colors.push(shade * 0.94, shade, shade * 1.07, 1);
      if (data.uvs) data.uvs.push(0, 0);
    }
    data.normals.push(...v.normals);
    for (const k of v.indices) data.indices.push(start + k);
  }
  box(-0.2, 0.59, 0.746, 0.031, 0.558, 0.125, 0.036);
  box(0.295, 0.855, 0.705, 0.99, 0.12, 0.078, 0.028);
  box(0.26, 0.593, 0.661, 0.68, 0.051, 0.071, 0.047);
  box(0.306, 0.786, 0.661, 0.235, 0.072, 0.041, 0.021);
  box(0.31, 0.788, 0.631, 0.169, 0.019, 0.025, 0.32);
  box(0.309, 0.399, 0.665, 0.78, 0.115, 0.046, 0.025);
}

export const wheelHub = new Vector3(0.548, 0.905, -0.382);
export const wheelAxis = new Vector3(1, 0.4, 0).normalize();

export function splitDoors(name, data, mesh, doors, shadow, steering) {
  const spec = islands[name];
  if (!spec || !doors) return data;
  if (data.indices.length !== spec[0] * 3) throw Error('Check C-Elysée panel layout: ' + name);
  const wheel = steering && name === 'Cabin' ? piece(data) : null;
  const body = piece(data),
    panels = doors.map(() => piece(data));
  const cut = name === 'Glass' || name === 'Cabin';
  for (let i = 0; i < spec[0]; i++) {
    const tri = data.indices.subarray(i * 3, i * 3 + 3);
    // The inclined rim and crossbar are two separate baked islands.
    if (wheel && i >= 2280 && i < 2436) {
      wheel.add(tri);
      continue;
    }
    const side = inside(i, spec[1]) ? 0 : inside(i, spec[2]) ? 1 : -1;
    if (side === -1) body.add(tri);
    else {
      panels[side].add(tri, cut ? 1 : 0);
      if (cut) body.add(tri, -1);
    }
  }
  if (wheel) {
    wheel.out.applyToMesh(steering);
    steering.parent = mesh.parent;
    steering.material = mesh.material;
    steering.setPivotPoint(wheelHub);
    steering.receiveShadows = true;
    shadow.addShadowCaster(steering);
  }
  panels.forEach(({ out }, i) => {
    if (name === 'Cabin') trim(out, i === 0 ? 1 : -1);
    const panel = new Mesh(mesh.name + ' door ' + i, mesh.getScene());
    out.applyToMesh(panel);
    panel.parent = doors[i];
    panel.material = mesh.material;
    panel.receiveShadows = true;
    if (name !== 'Glass') shadow.addShadowCaster(panel);
  });
  return body.out;
}
