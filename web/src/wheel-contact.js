// Query the actual asphalt and concrete triangles in local east/north
// coordinates. The terrain grid under these surfaces is intentionally sunk.
export function roadSampler({ road_pos: p, road_idx, road_concrete_idx }) {
  const cells = new Map();
  const bin = (x) => Math.floor(x / 6);
  const key = (i, j) => i * 65536 + j;
  for (const indices of [road_idx, road_concrete_idx]) {
    if (!indices) continue;
    for (let k = 0; k < indices.length; k += 3) {
      const a = 3 * indices[k],
        b = 3 * indices[k + 1],
        c = 3 * indices[k + 2];
      const bx = p[b] - p[a],
        by = p[b + 1] - p[a + 1],
        cx = p[c] - p[a],
        cy = p[c + 1] - p[a + 1];
      const det = bx * cy - by * cx;
      if (Math.abs(det) < 1e-7) continue;
      const face = [
        p[a],
        p[a + 1],
        p[a + 2],
        cy / det,
        -cx / det,
        -by / det,
        bx / det,
        p[b + 2] - p[a + 2],
        p[c + 2] - p[a + 2],
      ];
      const i1 = bin(Math.max(p[a], p[b], p[c])),
        j1 = bin(Math.max(p[a + 1], p[b + 1], p[c + 1]));
      for (let i = bin(Math.min(p[a], p[b], p[c])); i <= i1; i++) {
        for (let j = bin(Math.min(p[a + 1], p[b + 1], p[c + 1])); j <= j1; j++) {
          const id = key(i, j);
          if (!cells.has(id)) cells.set(id, []);
          cells.get(id).push(face);
        }
      }
    }
  }
  return (x, y) => {
    const faces = cells.get(key(bin(x), bin(y)));
    if (!faces) return;
    for (const f of faces) {
      const dx = x - f[0],
        dy = y - f[1];
      const u = dx * f[3] + dy * f[4],
        v = dx * f[5] + dy * f[6];
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1.000001) return f[2] + u * f[7] + v * f[8];
    }
  };
}

// Only query paving outside the carriageway. In the raw survey, some
// sidewalk triangles climb to a neighbouring roof. Limit those outliers
// relative to a nearby road while retaining the measured height at ramps.
export function pavementSampler(ground, arrays) {
  const sample = roadSampler({ road_pos: arrays.sidewalk_pos, road_idx: arrays.sidewalk_idx });
  return (x, y) => {
    const z = sample(x, y);
    if (z === undefined) return;
    const terrain = ground.heightAt(x, y);
    for (const d of [0.4, 1.1, 2.2]) {
      const road =
        ground.roadAt(x + d, y) ??
        ground.roadAt(x - d, y) ??
        ground.roadAt(x, y + d) ??
        ground.roadAt(x, y - d);
      if (road !== undefined) return Math.min(z, road + 0.17 + 0.035 * d);
    }
    return Math.min(z, terrain + 0.18);
  };
}

// Least-squares fit to the four contact patches. Heading rotates about
// World Y, pitch about local Z and roll about the resulting forward axis.
export function wheelPose(ground, x, y, heading, axles = [1.3, 0.72], patches) {
  const [a, b] = axles,
    c = Math.cos(heading),
    s = Math.sin(heading);
  const sample = (u, v) => {
    const e = x + c * u - s * v,
      n = y + s * u + c * v;
    return ground.roadAt?.(e, n) ?? ground.walkAt?.(e, n) ?? ground.heightAt(e, n);
  };
  const fl = sample(a, b),
    fr = sample(a, -b),
    rl = sample(-a, b),
    rr = sample(-a, -b);
  const z = (fl + fr + rl + rr) / 4;
  if (Math.max(fl, fr, rl, rr) - Math.min(fl, fr, rl, rr) > 0.9) {
    const center = sample(0, 0);
    patches?.fill(center);
    return { z: center, pitch: 0, roll: 0 };
  }
  if (patches) {
    patches[0] = fl;
    patches[1] = fr;
    patches[2] = rl;
    patches[3] = rr;
  }
  const pitch = Math.atan2(fl + fr - rl - rr, 4 * a);
  const roll = Math.atan2((fl + rl - fr - rr) * Math.cos(pitch), 4 * b);
  return { z, pitch, roll };
}
