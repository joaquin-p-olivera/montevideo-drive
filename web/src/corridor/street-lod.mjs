// Give flat doors and windows raised frames at walking distance. Keep the
// original pane underneath, so the surface is closed at both distances.
export function openingTrim(entries) {
  const positions = [];
  const colors = [];
  const ranges = new Map();
  for (const entry of entries.values()) {
    for (const part of entry.parts) {
      if (part.lod !== 'far' || !['glass', 'wood', 'metal'].includes(part.material)) continue;
      const points = part.position;
      for (let i = 0; i < points.length; i += 12) {
        const dx = points[i + 3] - points[i];
        const dz = points[i + 5] - points[i + 2];
        const width = Math.hypot(dx, dz);
        const height = points[i + 7] - points[i + 1];
        if (width < 0.25 || height < 0.25) continue;
        const ux = dx / width;
        const uz = dz / width;
        function point(x, y, depth) {
          positions.push(
            points[i] + ux * x - uz * depth,
            points[i + 1] + y,
            points[i + 2] + uz * x + ux * depth
          );
          colors.push(104, 110, 108, 255);
        }
        const start = positions.length / 3;
        const inset = Math.min(0.065, width * 0.08);
        const outer = [
          [0, 0],
          [width, 0],
          [width, height],
          [0, height],
        ];
        const inner = [
          [inset, inset],
          [width - inset, inset],
          [width - inset, height - inset],
          [inset, height - inset],
        ];
        for (let j = 0; j < 4; j++) {
          const k = (j + 1) % 4;
          const [a, b, c, d] = [outer[j], outer[k], inner[k], inner[j]];
          point(...a, 0.065);
          point(...b, 0.065);
          point(...c, 0.065);
          point(...d, 0.065);
          point(...b, 0);
          point(...b, 0.065);
          point(...a, 0.065);
          point(...a, 0);
          point(...d, 0);
          point(...d, 0.065);
          point(...c, 0.065);
          point(...c, 0);
        }
        if (part.material === 'glass' && width > 0.85) {
          const mid = width / 2;
          point(mid - 0.022, inset, 0.035);
          point(mid + 0.022, inset, 0.035);
          point(mid + 0.022, height - inset, 0.035);
          point(mid - 0.022, height - inset, 0.035);
        }
        let range = ranges.get(part.wall);
        if (!range) {
          range = {
            minX: Infinity,
            maxX: -Infinity,
            minZ: Infinity,
            maxZ: -Infinity,
            spans: [],
            active: false,
          };
          ranges.set(part.wall, range);
        }
        range.minX = Math.min(range.minX, points[i], points[i + 3]);
        range.maxX = Math.max(range.maxX, points[i], points[i + 3]);
        range.minZ = Math.min(range.minZ, points[i + 2], points[i + 5]);
        range.maxZ = Math.max(range.maxZ, points[i + 2], points[i + 5]);
        range.spans.push([start, positions.length / 3]);
      }
    }
  }
  if (!positions.length) return null;
  return {
    material: 'metal',
    roughness: 0.38,
    position: new Float32Array(positions),
    color: new Uint8Array(colors),
    ranges,
  };
}

// Only the tail of the metal index buffer is dynamic. Keep full-detail
// materials in its prefix and use hysteresis to avoid flicker at the edge.
export function bindTrim(geometry, ranges, firstVertex) {
  const prefix = (firstVertex / 4) * 6;
  geometry.setDrawRange(0, prefix);
  return (x, z) => {
    let changed = false;
    let active = 0;
    for (const row of ranges.values()) {
      const dx = Math.max(0, row.minX - x, x - row.maxX);
      const dz = Math.max(0, row.minZ - z, z - row.maxZ);
      const close = dx * dx + dz * dz <= (row.active ? 38 : 30) ** 2;
      if (close !== row.active) changed = true;
      row.active = close;
      if (close) active++;
    }
    if (changed) {
      const indices = geometry.index.array;
      let cursor = prefix;
      for (const row of ranges.values()) {
        if (!row.active) continue;
        for (const [start, end] of row.spans) {
          for (let i = firstVertex + start; i < firstVertex + end; i += 4) {
            indices.set([i, i + 1, i + 2, i, i + 2, i + 3], cursor);
            cursor += 6;
          }
        }
      }
      geometry.setDrawRange(0, cursor);
      geometry.index.needsUpdate = true;
    }
    return active;
  };
}
