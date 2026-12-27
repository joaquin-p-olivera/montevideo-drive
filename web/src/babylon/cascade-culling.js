// Project the world AABB onto the two axes of the orthographic shadow map.
// Ignore depth so even a distant wall between the sun and the camera can cast.
function outside(box, m, limit) {
  const c = box.centerWorld;
  const r = box.extendSizeWorld;
  for (let axis = 0; axis < 2; axis++) {
    const x = m[axis],
      y = m[axis + 4],
      z = m[axis + 8];
    const center = x * c.x + y * c.y + z * c.z + m[axis + 12];
    const radius = Math.abs(x) * r.x + Math.abs(y) * r.y + Math.abs(z) * r.z;
    if (Math.abs(center) > limit + radius) return true;
  }
  return false;
}

export function cascadeCulling(shadow, single = false) {
  const map = shadow.getShadowMap();
  const cascaded = shadow.numCascades > 1;
  if (!cascaded && !(single && shadow.getTransformMatrix && map.getRenderWidth)) return null;
  if (map.getCustomRenderList) return null;
  const tiles = new WeakSet();
  const passes = Array.from({ length: cascaded ? shadow.numCascades : 1 }, () => ({
    list: [],
    total: 0,
    rejected: 0,
    skippedIndices: 0,
  }));
  // Four texels of safety on each edge for filtering and rounding.
  const limit = 1 + 8 / map.getRenderWidth();
  map.getCustomRenderList = (layer, meshes, count) => {
    const pass = passes[layer];
    if (!pass) return null;
    pass.total = count;
    pass.rejected = pass.skippedIndices = pass.list.length = 0;
    const m = (cascaded ? shadow.getCascadeTransformMatrix(layer) : shadow.getTransformMatrix())?.m;
    if (!m || m[3] !== 0 || m[7] !== 0 || m[11] !== 0 || m[15] !== 1) return null;
    for (let i = 0; i < count; i++) {
      const mesh = meshes[i];
      if (tiles.has(mesh) && outside(mesh.getBoundingInfo().boundingBox, m, limit)) {
        pass.rejected++;
        pass.skippedIndices += mesh.getTotalIndices();
      } else pass.list.push(mesh);
    }
    return pass.list;
  };
  map.onAfterUnbindObservable.add(() => {
    for (const pass of passes) pass.list.length = 0;
  });
  return {
    track: (mesh) => tiles.add(mesh),
    stats: () => passes.map(({ total, rejected, skippedIndices }) => ({ total, rejected, skippedIndices })),
  };
}
