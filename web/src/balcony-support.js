// Intersect the measured wall triangles with the middle of a slab. A
// building's maximum roof height says nothing about a setback below it.
export function balconySupport({ wall_bld: owners, wall_pos: positions }, segments) {
  const walls = new Map(segments.map(({ id }) => [id, []]));
  for (let i = 0; i < owners.length; i += 3) {
    const id = owners[i];
    walls.get(id)?.push(i * 3);
  }

  return (segment, elevation) => {
    const { id, ax, ay, bx, by, nx, ny } = segment;
    const length = Math.hypot(bx - ax, by - ay);
    const dx = (bx - ax) / length,
      dy = (by - ay) / length;
    const spans = [];
    for (const offset of walls.get(id) ?? []) {
      let start = Infinity,
        end = -Infinity;
      for (let i = 0; i < 3; i++) {
        const a = offset + i * 3,
          b = offset + ((i + 1) % 3) * 3;
        const za = positions[a + 2],
          zb = positions[b + 2];
        if (elevation < Math.min(za, zb) || elevation >= Math.max(za, zb)) continue;
        const t = (elevation - za) / (zb - za);
        const x = positions[a] + t * (positions[b] - positions[a]) - ax;
        const y = positions[a + 1] + t * (positions[b + 1] - positions[a + 1]) - ay;
        // A return or a parallel facade behind a setback cannot carry this run.
        if (Math.abs(x * nx + y * ny) > 0.025) {
          end = -Infinity;
          break;
        }
        const u = x * dx + y * dy;
        start = Math.min(start, u);
        end = Math.max(end, u);
      }
      start = Math.max(0, start);
      end = Math.min(length, end);
      if (end > start) spans.push([start, end]);
    }
    spans.sort((a, b) => a[0] - b[0]);
    const runs = [];
    for (const span of spans) {
      const tail = runs.at(-1);
      if (tail && span[0] <= tail[1] + 0.025) tail[1] = Math.max(tail[1], span[1]);
      else runs.push(span);
    }
    return runs;
  };
}
