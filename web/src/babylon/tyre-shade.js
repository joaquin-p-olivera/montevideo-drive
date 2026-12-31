import { Mesh, StandardMaterial, VertexBuffer, VertexData } from '@babylonjs/core';

// Four contact shadows in one draw. The body shadow follows the chassis,
// these follow the actual contact planes, including diagonal articulation.
export function tyreShade(root, [half, track]) {
  const scene = root.getScene();
  const mesh = new Mesh('Tyre occlusion', scene);
  mesh.parent = root;
  mesh.isPickable = false;
  mesh.hasVertexAlpha = true;
  const mat = (mesh.material = new StandardMaterial(mesh.name, scene));
  mat.disableLighting = true;
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.zOffset = -1;
  const data = new VertexData();
  const steps = 16;
  const stride = steps * 2 + 1;
  const pos = (data.positions = new Float32Array(4 * stride * 3));
  const rgba = (data.colors = new Float32Array(4 * stride * 4));
  data.indices = [];
  const disc = Array.from({ length: steps }, (_, i) => {
    const a = (Math.PI * 2 * i) / steps;
    return [Math.cos(a), Math.sin(a)];
  });
  for (let n = 0; n < 4; n++) {
    const o = n * stride;
    for (let i = 0; i < steps; i++) {
      const a = o + 1 + i,
        b = o + 1 + ((i + 1) % steps);
      data.indices.push(o, a, b, a, a + steps, b, b, a + steps, b + steps);
    }
  }
  function place(p) {
    for (let i = 0; i < 4; i++) {
      const front = i < 2,
        side = i % 2 ? 1 : -1;
      const x = front ? half : -half,
        z = side * track;
      const y = 0.012 - (front ? 1 : -1) * side * (p.wheelTwist ?? 0);
      const weight = Math.min(1, 2 * (p.wheelLoad?.[i] ?? 0.25));
      const alpha = (0.57 + 0.38 * weight) * Math.max(0, 1 - 10 * (p.wheelAir?.[i] ?? 0));
      const angle = front ? (p.wheelAngle ?? 0) : 0;
      const c = Math.cos(angle),
        s = Math.sin(angle);
      const center = i * stride;
      pos[center * 3] = x;
      pos[center * 3 + 1] = y;
      pos[center * 3 + 2] = z;
      rgba[center * 4 + 3] = alpha;
      for (let j = 0; j < 2 * steps; j++) {
        const k = center + 1 + j;
        const [u, v] = disc[j % steps];
        const a = u * (j < steps ? 0.095 + 0.085 * weight : 0.39),
          b = v * (j < steps ? 0.096 : 0.225);
        pos[3 * k] = x + c * a + s * b;
        pos[3 * k + 1] = y;
        pos[3 * k + 2] = z - s * a + c * b;
        rgba[4 * k + 3] = j < steps ? 0.68 * alpha : 0;
      }
    }
  }
  place({});
  data.applyToMesh(mesh, true);
  return (player) => {
    place(player);
    mesh.updateVerticesData(VertexBuffer.PositionKind, pos);
    mesh.updateVerticesData(VertexBuffer.ColorKind, rgba);
  };
}
