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
