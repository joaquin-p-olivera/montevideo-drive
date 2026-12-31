import {
  CreateCylinderVertexData,
  CreateIcoSphereVertexData,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  VertexData,
  Matrix,
} from '@babylonjs/core';
import { instanceView, localBox } from './instance-view.js';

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

// Keep trunk and crown in one prototype so they share culling, depth
// and fog. The narrow trunk penetrates the sloping triangle at its base.
export function perimeterTree() {
  // Overlap three unequal masses and interpolate the leaf normals. A
  // position-based displacement keeps the duplicated UV seams closed.
  function tuft(x, y, z, r, h, width) {
    const lobe = CreateIcoSphereVertexData({ subdivisions: 2, radius: 1, flat: false });
    const p = lobe.positions;
    lobe.colors = [];
    for (let i = 0; i < p.length; i += 3) {
      const fleck = Math.sin(13 * p[i] + 5 * p[i + 1] + 8 * p[i + 2] + 7 * x);
      const gain = 0.92 + 0.3 * p[i + 1] + 0.16 * fleck;
      lobe.colors.push(0.061 * gain, 0.117 * gain, 0.038 * gain, 1);
      for (let j = i; j < i + 3; j++) p[j] *= 1 + 0.115 * fleck;
    }
    lobe.transform(Matrix.Scaling(r, h, width).setTranslationFromFloats(x, y, z));
    return lobe;
  }
  const crown = tuft(-0.12, 0.71, -0.11, 0.78, 0.29, 0.77);
  crown.merge([tuft(0.48, 0.56, 0.03, 0.62, 0.22, 0.71), tuft(-0.39, 0.51, 0.29, 0.61, 0.18, 0.63)]);
  const trunk = CreateCylinderVertexData({
    // Keep the tapered stem visible against bright water at 400–550 m.
    diameterTop: 0.14,
    diameterBottom: 0.21,
    height: 0.62,
    tessellation: 5,
  });
  trunk.transform(Matrix.Translation(0, 0.25, 0));
  trunk.colors = Array.from({ length: trunk.positions.length / 3 }, () => [0.13, 0.081, 0.05, 1]).flat();
  return crown.merge(trunk);
}

// The perimeter is outside the shadow and mirror lists. Cull only these
// colour/prepass instances, using the current camera's actual clip planes.
function crownCell(mesh, source) {
  const box = localBox(mesh);
  const matrices = source.slice();
  const slots = new Uint32Array(source.length / 16);
  for (let i = 0; i < slots.length; i++) slots[i] = i;
  mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
  // A static tree's previous transform is its own, not the last occupant
  // of the compacted slot. Keep the full cell bounds for subsequent turns.
  mesh.thinInstanceSetBuffer('previousMatrix', matrices, 16, false);
  return (view) => {
    let count = 0,
      changed = false;
    for (let i = 0; i < slots.length; i++) {
      const offset = i * 16;
      if (view.skip(source, offset, box, false, true)) continue;
      if (slots[count] !== i) {
        slots[count] = i;
        matrices.set(source.subarray(offset, offset + 16), count * 16);
        changed = true;
      }
      count++;
    }
    mesh.isVisible = count > 0;
    // Keep the instanced shader layout even for a completely hidden cell.
    mesh.thinInstanceCount = Math.max(1, count);
    if (changed) {
      mesh.thinInstanceBufferUpdated('matrix');
      mesh.thinInstanceBufferUpdated('previousMatrix');
    }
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
    const yaw = x * 0.43 + z * 0.69;
    const m = Matrix.Scaling(r, h, r * (0.93 + 0.13 * Math.cos(yaw)))
      .multiply(Matrix.RotationY(yaw))
      .setTranslationFromFloats(x, y, z);
    insert('crown', m.m, [1, 1, 1, 1]);
  }
  const tree = perimeterTree();
  const crowns = [];
  for (const { kind, poses, rgba } of cells.values()) {
    const mesh =
      kind === 'block' ? MeshBuilder.CreateBox('Outer blocks', {}, scene) : new Mesh('Outer crowns', scene);
    if (kind === 'crown') tree.applyToMesh(mesh);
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
    if (kind === 'crown') crowns.push(crownCell(mesh, Float32Array.from(poses)));
    else mesh.thinInstanceSetBuffer('matrix', Float32Array.from(poses), 16, true);
    if (kind === 'block') mesh.thinInstanceSetBuffer('color', Float32Array.from(rgba), 4, true);
    mesh.thinInstanceRefreshBoundingInfo();
    mesh.freezeWorldMatrix();
  }
  const view = instanceView();
  scene.onBeforeCameraRenderObservable.add(() => {
    view.begin(scene.skipFrustumClipping ? null : scene.frustumPlanes);
    for (const select of crowns) select(view);
  });
}
