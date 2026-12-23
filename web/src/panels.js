import * as Geo from './geometry/index.js';
export function validateCuts(city, details, panels, protectedIds) {
  const { wall_bld: ids, wall_pos: xyz, wall_front: front } = city.arrays;
  const walls = new Set(),
    doors = new Set();
  for (const panel of panels) {
    const { building, triangles, door, ends, cut } = panel;
    const fail = () => {
      throw Error('Stale facade anchor ' + building);
    };
    if (protectedIds.has(building) || !triangles.length || cut.length !== 4) fail();
    let bottom = Infinity;
    const tops = [-Infinity, -Infinity];
    for (const i of triangles) {
      if (walls.has(i) || i % 3 || !front[i]) fail();
      walls.add(i);
      for (let j = i; j < i + 3; j++) {
        const side = ends.findIndex(([x, y]) => x === xyz[3 * j] && y === xyz[3 * j + 1]);
        if (ids[j] !== building || side < 0) fail();
        const height = xyz[3 * j + 2];
        bottom = Math.min(bottom, height);
        tops[side] = Math.max(tops[side], height);
      }
    }
    if (bottom !== panel.bottom || Math.abs(Math.min(...tops) - cut[2][1]) > 0.0001) fail();
    if (door !== null) {
      const pos = details.doors[door];
      if (!pos || doors.has(door) || !panel.entry) fail();
      const [ex, ey, ez] = panel.entry;
      if (Math.hypot(pos[0] - ex, pos[1] + ez, pos[2] - ey) > 0.36) fail();
      const [x, y, z] = cut[0],
        dx = cut[1][0] - x,
        dz = cut[1][2] - z;
      const u = ((pos[0] - x) * dx + (-pos[1] - z) * dz) / (dx * dx + dz * dz);
      if (u <= 0 || u >= 1 || Math.hypot(pos[0] - x - u * dx, pos[1] + z + u * dz, pos[2] - y) > 0.36) fail();
      doors.add(door);
    }
  }
  return { walls, doors };
}

// Clip in elevation, keeping the exact roof contour above the rectangular cut.
export function capAbove(triangle, y) {
  const out = [];
  for (let i = 0; i < 3; i++) {
    const a = triangle[i],
      b = triangle[(i + 1) % 3];
    if (a.y > y) out.push(a);
    if (a.y > y !== b.y > y) out.push(a.clone().lerp(b, (y - a.y) / (b.y - a.y)));
  }
  return out;
}

export function batchRanges(panels, meshes) {
  let offset = 0;
  const starts = meshes.map((m) => {
    const first = offset;
    offset += m.geometry.index.count / 3;
    return first;
  });
  for (const p of panels)
    for (const r of [...p.near, ...p.far]) {
      const first = starts[r.primitive];
      if (
        first === undefined ||
        r.firstTriangle < 0 ||
        r.firstTriangle + r.count > meshes[r.primitive].geometry.index.count / 3
      )
        throw Error('Invalid panel batch');
      r.firstTriangle += first;
      r.primitive = 0;
    }
}

export function panelLevels(panels, meshes, limit) {
  const groups = meshes.map((mesh) => {
    const index = mesh.geometry.index;
    index.setUsage(Geo.dynamic);
    return { mesh, index, all: index.array.slice(), bounds: new Geo.Bounds() };
  });
  for (const p of panels) {
    p.center = new Geo.Point().fromArray(p.cut[0]).lerp(new Geo.Point().fromArray(p.cut[2]), 0.5);
    // Include the projecting slab, cornice and the skirt below grade.
    p.bounds = new Geo.Bounds()
      .setFromPoints(p.cut.map((a) => new Geo.Point().fromArray(a)))
      .expandByScalar(2);
    for (const range of [...p.near, ...p.far]) {
      const group = groups[range.primitive];
      const start = 3 * range.firstTriangle,
        end = start + 3 * range.count;
      if (!group || start < 0 || end > group.all.length || !range.count) throw Error('Invalid facade range');
      range.indices = group.all.subarray(start, end);
    }
  }
  return (position) => {
    let changed = false;
    for (const panel of panels) {
      const near =
        panel.center.distanceToSquared(position) < (limit + (panel.active === 'near' ? 14 : 0)) ** 2;
      const level = near ? 'near' : 'far';
      if (panel.active !== level) {
        panel.active = level;
        changed = true;
      }
    }
    if (!changed) return;
    for (const group of groups) {
      group.count = 0;
      group.bounds.makeEmpty();
    }
    for (const p of panels)
      for (const range of p[p.active]) {
        const g = groups[range.primitive];
        g.bounds.union(p.bounds);
        g.index.array.set(range.indices, g.count);
        g.count += range.indices.length;
      }
    for (const { index, mesh, count, bounds } of groups) {
      mesh.geometry.boundingSphere = bounds.getBoundingSphere(mesh.geometry.boundingSphere || new Geo.Ball());
      mesh.visible = count > 0;
      mesh.geometry.setDrawRange(0, count);
      index.clearUpdateRanges();
      if (count) index.addUpdateRange(0, count);
      index.needsUpdate = true;
    }
  };
}

// The low-resolution street probe needs a closed silhouette, not fittings
// or normal maps. Combine the far stream once into a single tinted surface.
