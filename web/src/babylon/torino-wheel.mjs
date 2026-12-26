// Vertex span of the rim, spokes, hub and emblem in the reduced 027 body.
// The column and stalks stay fixed. Fall back to an intact body if the
// mesh is replaced without updating this binding.
export function extractSteering(data) {
  const start = 49425,
    end = 49879;
  const inside = (i) => i >= start && i < end;
  const indices = data.indices.filter(inside);
  if (indices.length !== 583 * 3) return;
  const pivot = [5.0775, 1.712, -0.722];
  const positions = data.positions.slice(start * 3, end * 3);
  for (let i = 0; i < positions.length; i++) {
    positions[i] -= pivot[i % 3];
    if (Math.abs(positions[i]) > 0.24) return;
  }
  data.indices = data.indices.filter((i) => !inside(i));
  return {
    pivot,
    positions,
    indices: indices.map((i) => i - start),
    normals: data.normals.slice(start * 3, end * 3),
    uvs: data.uvs.slice(start * 2, end * 2),
  };
}
