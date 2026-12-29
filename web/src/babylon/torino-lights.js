import { Mesh, VertexData, StandardMaterial } from '@babylonjs/core';

// Individual lens islands of the converted VW17-230. Neither amber lens
// shares triangles with the service brake or the outer dipped reflector.
export function lampGroup(name, x, y, z) {
  if (name === 'headlights') return Math.abs(z) < 0.9 ? 'main' : null;
  if (name !== 'body') return null;
  const side = Math.abs(z);
  const front = x > 5.735 && y > 1.095 && y < 1.18 && side > 1.045 && side < 1.166;
  const rear = x < -5.825 && y > 1.385 && y < 1.551 && side > 1.033 && side < 1.192;
  const marker =
    side > 1.22 &&
    ((z > 0 && x > 4.19 && x < 4.372 && y > 1.19 && y < 1.28) ||
      (z < 0 && x > 4.385 && x < 4.565 && y > 0.825 && y < 0.915));
  return front || rear || marker ? (z < 0 ? 'left' : 'right') : null;
}
export function splitLamps(scene, parent, name, data, materials) {
  const keep = [],
    parts = new Map();
  const { positions: p, indices } = data;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2];
    const kind = lampGroup(name, p[a * 3], p[a * 3 + 1], p[a * 3 + 2]);
    if (!kind || [b, c].some((j) => lampGroup(name, p[j * 3], p[j * 3 + 1], p[j * 3 + 2]) !== kind)) {
      keep.push(a, b, c);
      continue;
    }
    if (!parts.has(kind)) parts.set(kind, { positions: [], normals: [], uvs: [], indices: [] });
    const piece = parts.get(kind);
    for (const j of [a, b, c]) {
      piece.positions.push(...p.subarray(3 * j, 3 * j + 3));
      piece.normals.push(...data.normals.subarray(3 * j, 3 * j + 3));
      piece.uvs.push(...data.uvs.subarray(2 * j, 2 * j + 2));
      piece.indices.push(piece.indices.length);
    }
  }
  data.indices = keep;
  for (const [kind, geometry] of parts) {
    const mesh = new Mesh('027 ' + kind, scene);
    mesh.parent = parent;
    mesh.material = materials[kind];
    Object.assign(new VertexData(), geometry).applyToMesh(mesh);
  }
}

// Cabinet-mounted annunciator just above the instrument binnacle.
export function telltales(scene, parent, texture) {
  const panel = new Mesh('027 testigos', scene);
  panel.parent = parent;
  const mat = (panel.material = new StandardMaterial(panel.name, scene));
  mat.disableLighting = true;
  mat.backFaceCulling = false;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const map = (mat.emissiveTexture = texture(canvas));
  const data = new VertexData();
  data.positions = [5.21, 1.927, -0.835, 5.21, 1.927, -0.605, 5.2, 1.885, -0.835, 5.2, 1.885, -0.605];
  data.indices = [0, 1, 2, 1, 3, 2];
  data.uvs = [0, 1, 1, 1, 0, 0, 1, 0];
  data.normals = Array(4).fill([-1, 0, 0]).flat();
  data.applyToMesh(panel);
  let last;
  return (lights, power) => {
    panel.setEnabled(!!lights?.cabin);
    if (!lights?.cabin) return;
    const { flashing, mode } = lights;
    const key = flashing + mode + !!power;
    if (last === key) return;
    last = key;
    const ctx = map.getContext();
    ctx.fillStyle = '#111719';
    ctx.fillRect(0, 0, 512, 96);
    dashArrows(ctx, flashing, 177, 48, 1);
    const high = mode === 'alta';
    ctx.strokeStyle = power ? (high ? '#55baff' : '#6afb94') : '#283431';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(263, 46, 28, -Math.PI / 2, Math.PI / 2);
    ctx.closePath();
    ctx.stroke();
    for (let y = 20; y <= 72; y += 13) {
      ctx.beginPath();
      ctx.moveTo(251, y);
      ctx.lineTo(212, y + (high ? 0 : 13));
      ctx.stroke();
    }
    map.update(true);
  };
}

// Draw the arrows explicitly so colour emoji fonts cannot override their state.
export function dashArrows(ctx, flashing, offset, yCenter, size) {
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(256 + side * offset, yCenter);
    ctx.scale(side * size, size);
    ctx.fillStyle = flashing === 2 || flashing === -side ? '#5aff77' : '#243531';
    ctx.beginPath();
    ctx.moveTo(-47, -13);
    for (const [x, y] of [
      [0, -13],
      [0, -33],
      [46, 0],
      [0, 33],
      [0, 13],
      [-47, 13],
    ])
      ctx.lineTo(x, y);
    ctx.fill();
    ctx.restore();
  }
}
