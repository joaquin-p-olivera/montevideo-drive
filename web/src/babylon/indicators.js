import { indicatorMask, lensSurface } from './elysee-indicators.js';
import { Mesh, VertexData, StandardMaterial, Color3 } from '@babylonjs/core';

// Clip the outer strip of each existing lens in body coordinates. This also
// handles a lamp made from a single quad, without tinting the brake light.
function strip(data, mesh, side, end) {
  const p = mesh.getVerticesData('position'),
    indices = mesh.getIndices();
  let edge = 0;
  for (let i = 2; i < p.length; i += 3) edge = Math.max(edge, p[i] * side);
  const cut = edge * 0.79;
  for (let i = 0; i < indices.length; i += 3) {
    const first = data.positions.length / 3;
    for (let j = 0; j < 3; j++) {
      const a = 3 * indices[i + j],
        b = 3 * indices[i + ((j + 1) % 3)];
      const u = p[a + 2] * side - cut,
        v = p[b + 2] * side - cut;
      if (u >= 0) data.positions.push(p[a] + end * 0.007, p[a + 1], p[a + 2] + side * 0.004);
      if ((u > 0 && v < 0) || (u < 0 && v > 0)) {
        const t = u / (u - v);
        data.positions.push(
          p[a] + t * (p[b] - p[a]) + end * 0.007,
          p[a + 1] + t * (p[b + 1] - p[a + 1]),
          side * (cut + 0.004)
        );
      }
    }
    for (let k = first + 2; k < data.positions.length / 3; k++) data.indices.push(first, k - 1, k);
  }
}

export function indicators(shell, front, rear, taxi) {
  const scene = shell.getScene();
  const amber = new StandardMaterial('Indicator amber', scene);
  amber.disableLighting = true;
  amber.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
  amber.backFaceCulling = false;
  amber.emissiveColor = new Color3(2.5, 0.55, 0.009);
  if (taxi) {
    const mask = indicatorMask(scene);
    amber.diffuseTexture = amber.emissiveTexture = mask;
    amber.useAlphaFromDiffuseTexture = true;
    amber.emissiveColor.set(4, 1.25, 0.25);
  }
  const surface = taxi ? lensSurface : strip;
  const parts = shell.getChildMeshes();
  const lenses = [-1, 1].map((side) => {
    const data = new VertexData();
    data.positions = [];
    data.indices = [];
    for (const part of parts) {
      if (part.material === front || part.material === rear)
        surface(data, part, side, part.material === front ? 1 : -1);
    }
    const mesh = new Mesh(side < 0 ? 'Left indicator' : 'Right indicator', scene);
    data.applyToMesh(mesh);
    mesh.material = amber;
    mesh.parent = shell;
    mesh.isPickable = false;
    mesh.setEnabled(false);
    return mesh;
  });
  return (signal, level = 1) => {
    amber.alpha = level;
    lenses[0].setEnabled(signal === 1 || signal === 2);
    lenses[1].setEnabled(signal === -1 || signal === 2);
  };
}
