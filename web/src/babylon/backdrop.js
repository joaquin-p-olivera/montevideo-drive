import { Mesh, MeshBuilder, StandardMaterial, VertexData, Matrix } from '@babylonjs/core';

export function unpackBackdrop(data) {
  const [vertices, boxes, plants] = data;
  if (
    ![vertices, boxes, plants].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    vertices % 3 ||
    data.length !== 3 + 7 * vertices + 20 * boxes + 5 * plants
  )
    throw Error('Invalid backdrop');
  const first = 3 + 7 * vertices,
    last = first + 20 * boxes;
  return {
    terrain: data.subarray(3, first),
    buildings: data.subarray(first, last),
    trees: data.subarray(last),
  };
}

// Attach only after shadow and mirror ownership has been established.
// Camera culling remains enabled independently for each perimeter cell.
export function backdrop(scene, data, facade) {
  const { terrain, buildings, trees } = unpackBackdrop(data);
  const material = new StandardMaterial('Outer district', scene);
  material.specularColor.set(0, 0, 0);
  material.backFaceCulling = false;
  const land = new Mesh('Perimeter terrain', scene);
  const vertices = new VertexData();
  const positions = [],
    colors = [],
    indices = [],
    normals = [];
  for (let i = 0; i < terrain.length; i += 7) {
    positions.push(...terrain.subarray(i, i + 3));
    colors.push(...terrain.subarray(i + 3, i + 7));
    indices.push(indices.length);
    normals.push(0, 1, 0);
  }
  Object.assign(vertices, { positions, colors, indices, normals });
  vertices.applyToMesh(land);
  land.material = material;
  land.freezeWorldMatrix();
  const cells = new Map();
  function insert(kind, m, tint) {
    const key = kind + '/' + Math.floor(m[12] / 240) + '/' + Math.floor(m[14] / 240);
    if (!cells.has(key)) cells.set(key, { kind, poses: [], rgba: [] });
    const cell = cells.get(key);
    cell.poses.push(...m);
    cell.rgba.push(...tint);
  }
  for (let i = 0; i < buildings.length; i += 20)
    insert('block', buildings.subarray(i, i + 16), buildings.subarray(i + 16, i + 20));
  for (let i = 0; i < trees.length; i += 5) {
    const [x, y, z, h, r] = trees.subarray(i, i + 5);
    const m = Matrix.Scaling(r, 0.43 * h, r).setTranslationFromFloats(x, y + 0.57 * h, z);
    insert('crown', m.m, [0.055, 0.126, 0.042, 1]);
  }
  for (const { kind, poses, rgba } of cells.values()) {
    const mesh =
      kind === 'block'
        ? MeshBuilder.CreateBox('Outer blocks', {}, scene)
        : MeshBuilder.CreateIcoSphere('Outer crowns', { subdivisions: 1 }, scene);
    if (kind === 'block' && facade) {
      // Estimate the bay pitch per cell without splitting instance batches.
      // Keep the box lids clear of the repeating window sheet.
      let width = 0,
        height = 0;
      for (let i = 0; i < poses.length; i += 16) {
        width += Math.hypot(poses[i], poses[i + 2]) + Math.hypot(poses[i + 8], poses[i + 10]);
        height += Math.abs(poses[i + 5]);
      }
      const count = poses.length / 16;
      const uv = mesh.getVerticesData('uv'),
        normals = mesh.getVerticesData('normal');
      for (let i = 0; i < uv.length / 2; i++) {
        const side = Math.abs(normals[3 * i + 1]) < 0.5;
        uv[2 * i] *= side ? Math.max(1, Math.round(width / (2 * count * 3.3))) / 4 : 0;
        uv[2 * i + 1] *= side ? Math.max(1, Math.round(height / (count * 3.1))) / 4 : 0;
      }
      mesh.setVerticesData('uv', uv);
      mesh.material = facade;
    } else mesh.material = material;
    mesh.thinInstanceSetBuffer('matrix', Float32Array.from(poses), 16, true);
    mesh.thinInstanceSetBuffer('color', Float32Array.from(rgba), 4, true);
    mesh.thinInstanceRefreshBoundingInfo();
    mesh.freezeWorldMatrix();
  }
}
