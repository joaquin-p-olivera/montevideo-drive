import { Vector3 } from '@babylonjs/core';

// Sample deformed vertices in world space, relative to the moving route origin.
// The shopping shot traverses -X, so the lateral axis there is Z.
export function envelope(root, sideways) {
  const min = [Infinity, Infinity, Infinity],
    max = min.map((x) => -x);
  const v = new Vector3();
  for (const mesh of root.getChildMeshes()) {
    if (!mesh.isEnabled() || !mesh.getTotalVertices()) continue;
    const matrix = mesh.computeWorldMatrix(true);
    const points = mesh.getPositionData(!!mesh.skeleton);
    for (let i = 0; i < points.length; i += 3) {
      Vector3.TransformCoordinatesFromFloatsToRef(points[i], points[i + 1], points[i + 2], matrix, v);
      const x = v.x - root.position.x,
        z = v.z - root.position.z;
      const coords = sideways ? [z, v.y, -x] : [x, v.y, z];
      for (let j = 0; j < 3; j++) {
        min[j] = Math.min(min[j], coords[j]);
        max[j] = Math.max(max[j], coords[j]);
      }
    }
  }
  return { min, max };
}
