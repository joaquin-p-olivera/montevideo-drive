// The static batches already have world-space coordinates. Cut only dense,
// opaque batches and keep a single set of vertex buffers per original cell.
// Partition whole triangles. Babylon derives each child's bounds from its
// actual indices, including long triangles that straddle the cut.
export function splitDense({ kind, positions, indices }, { left, right, top, bottom }) {
  if ((kind !== 'paint' && kind !== 'metal') || indices.length < 9000) return 0;
  const axis = right - left >= bottom - top ? 0 : 2;
  const low = axis ? top : left;
  const high = axis ? bottom : right;
  const width = high - low;
  if (width < 32) return 0;
  const cut = (low + high) * 1.5;
  let count = 0,
    end = -Infinity,
    start = Infinity;
  const side = new Uint8Array(indices.length / 3);
  for (let i = 0; i < indices.length; i += 3) {
    const a = positions[indices[i] * 3 + axis];
    const b = positions[indices[i + 1] * 3 + axis];
    const c = positions[indices[i + 2] * 3 + axis];
    if (a + b + c < cut) {
      count += 3;
      end = Math.max(end, a, b, c);
    } else {
      side[i / 3] = 1;
      start = Math.min(start, a, b, c);
    }
  }
  // Extra dispatches are only worthwhile for two substantial, separated groups.
  if (Math.min(count, indices.length - count) < indices.length / 5 || end - start > width / 5) return 0;
  const sorted = new indices.constructor(indices.length);
  let first = 0,
    second = count;
  for (let i = 0; i < indices.length; i += 3) {
    if (side[i / 3]) {
      for (let j = 0; j < 3; j++) sorted[second++] = indices[i + j];
    } else {
      for (let j = 0; j < 3; j++) sorted[first++] = indices[i + j];
    }
  }
  indices.set(sorted);
  return count;
}

// Bound the indexed vertices, not the ownership cell. A triangle spanning
// several boxes is rejected only when all boxes miss the SAME plane.
export function cameraBounds({ g, split, left, right, top, bottom }) {
  if (!['paint', 'metal', 'trim'].includes(g.kind) || g.indices.length < 3000) return;
  if (![left, right, top, bottom].every(Number.isFinite)) return;
  const size = 6;
  const sx = size / Math.max(1, right - left);
  const sz = size / Math.max(1, bottom - top);
  const p = g.positions;
  function build(start, end) {
    const grid = [];
    for (let j = start; j < end; j++) {
      const i = 3 * g.indices[j];
      const x = p[i],
        y = p[i + 1],
        z = p[i + 2];
      if (!Number.isFinite(x + y + z)) return;
      const key = Math.min(size - 1, ((x - left) * sx) | 0) + size * Math.min(size - 1, ((z - top) * sz) | 0);
      const b = (grid[key] ??= [x, y, z, x, y, z]);
      b[0] = Math.min(b[0], x);
      b[1] = Math.min(b[1], y);
      b[2] = Math.min(b[2], z);
      b[3] = Math.max(b[3], x);
      b[4] = Math.max(b[4], y);
      b[5] = Math.max(b[5], z);
    }
    return grid.filter(Boolean);
  }
  return split ? [build(0, split), build(split, g.indices.length)] : [build(0, g.indices.length)];
}

export function intersectsCamera(boxes, planes) {
  for (const plane of planes) {
    const { x, y, z } = plane.normal;
    // Babylon camera planes are normalized. Leave a metre for the near
    // edge and return to the stock test for degenerate planes.
    const length = x * x + y * y + z * z;
    if (!(length > 0.999 && length < 1.001 && Number.isFinite(plane.d))) return true;
  }
  outer: for (const plane of planes) {
    const { x, y, z } = plane.normal;
    const ix = x > 0 ? 3 : 0,
      iy = y > 0 ? 4 : 1,
      iz = z > 0 ? 5 : 2;
    for (const box of boxes) if (box[ix] * x + box[iy] * y + box[iz] * z + plane.d >= -1.001) continue outer;
    return false;
  }
  return true;
}

export function bindCameraBounds(mesh, bounds) {
  const scene = mesh.getScene();
  const engine = scene.getEngine();
  const world = mesh.getWorldMatrix();
  const stamp = world.updateFlag;
  bounds.forEach((boxes, i) => {
    if (!boxes?.length) return;
    const part = bounds.length === 1 ? mesh : mesh.subMeshes[i];
    const stock = part.isInFrustum;
    part.isInFrustum = function (planes) {
      if (!stock.call(this, planes)) return false;
      if (
        planes !== scene.frustumPlanes ||
        engine.currentRenderPassId !== scene.activeCamera?.renderPassId ||
        !mesh.isWorldMatrixFrozen ||
        mesh.isVertexBufferUpdatable('position') ||
        mesh.parent ||
        mesh.hasInstances ||
        mesh.hasThinInstances ||
        mesh.skeleton ||
        mesh.morphTargetManager ||
        mesh.getWorldMatrix() !== world ||
        world.updateFlag !== stamp ||
        !world.isIdentity()
      )
        return true;
      if (intersectsCamera(boxes, planes)) return true;
      // A direct matrix write can leave Babylon's identity cache unchanged.
      const m = world.m;
      for (let j = 0; j < 16; j++) if (m[j] !== (j % 5 ? 0 : 1)) return true;
      return false;
    };
  });
}
