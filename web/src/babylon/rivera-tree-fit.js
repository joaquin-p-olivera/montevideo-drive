// Geometry adaptation of the shared street.glb prototype. All coordinates
// below are in model space, before the surveyed height and radius scales.
export function fitTreePart(p, role) {
  const leaves = role === 'jacaranda_tree_leaves';
  const bark = role === 'jacaranda_tree_trunk';
  const colors = leaves || bark ? new Float32Array((p.length / 3) * 4) : null;
  for (let j = 0, k = 0; j < p.length; j += 3, k += 4) {
    const x = p[j],
      y = p[j + 1],
      z = p[j + 2];
    const angle = Math.atan2(z, x);
    const radius = Math.hypot(x, z);
    const low = Math.max(0, 1 - y / 2.2);
    const flare = Math.max(0, 1 - Math.max(0, y) / 0.73);
    const rib = 0.5 + 0.5 * Math.cos(6 * angle + 1.5 * y + 0.73 * Math.sin(3 * angle));
    // Continuous across the shared trunk/branch/leaf seams. Keep the
    // heel buried, narrow the tips around gaps, retain the old top.
    const outer = Math.min(1, radius / 10);
    const gap = 0.5 + 0.31 * Math.sin(3 * angle + 0.25 * y) + 0.19 * Math.cos(7 * angle - 0.4 * y);
    const taper = 1 - 0.24 * low + flare * (0.14 + 0.23 * rib) - 0.18 * outer * gap;
    const scale = Math.min(taper, 12.9 / Math.max(radius, 0.01));
    p[j] = x * scale;
    p[j + 2] = z * scale;
    p[j + 1] = y < 2.2 ? y * 2.55 : 5.61 + (y - 2.2) * 0.807;
    if (leaves) {
      // Cooler shadow pockets and warm ends belong to whole sprays.
      const light = 0.5 + 0.5 * Math.sin(0.76 * x + 0.39 * y) * Math.cos(0.67 * z - 0.31 * y);
      const open = 0.44 + 0.46 * outer + (0.38 * y) / 19.55;
      colors[k] = open * (0.92 + 0.86 * light);
      colors[k + 1] = open * (1.22 + 0.44 * light);
      colors[k + 2] = open * (1.33 - 0.45 * light);
      colors[k + 3] = 1;
    } else if (bark) {
      const patch = 0.5 + 0.5 * Math.sin(11 * x + 7 * z + 3 * y) * Math.cos(9 * z - 4 * y);
      const value = (0.48 + 0.39 * rib + 0.41 * patch) * (1 - 0.49 * flare);
      colors[k] = value;
      colors[k + 1] = value * (0.91 + 0.21 * patch);
      colors[k + 2] = value * (0.82 + 0.29 * patch);
      colors[k + 3] = 1;
    }
  }
  return colors;
}

// A low irregular collar reuses the trunk atlas. The outer ring ends
// underground. The five buttresses blend into the existing stem and fade
// into the soil, without projecting a flat square onto the pavement.
export function treeFoot(data) {
  const { positions, normals, uvs, colors, indices } = data;
  const sides = 30;
  const start = positions.length / 3;
  const rings = [
    [0.18, 1.23, 0.015],
    [0.59, 0.76, 0.22],
    [0.96, 0.47, 0.17],
    [1.34, 0.416, 0.04],
    [1.54, 0.04, 0],
  ];
  for (const [j, [radius, height, bulge]] of rings.entries()) {
    for (let i = 0; i <= sides; i++) {
      const a = (2 * Math.PI * i) / sides;
      const x = Math.cos(a),
        z = Math.sin(a);
      const root = (0.5 + 0.5 * Math.cos(5 * a + 0.5 * j + 0.53 * Math.cos(3 * a))) ** 2;
      const reach = radius * (0.94 + 0.04 * Math.cos(3 * a) + 0.02 * Math.sin(7 * a));
      const slope = [3, 1.5, 0.32, 0.35, 2.3][j],
        len = Math.hypot(1, slope);
      positions.push(x * reach, height + root * bulge, z * reach - 0.21 * (1 - j / 4));
      normals.push((x * slope) / len, 1 / len, (z * slope) / len);
      uvs.push(0.62 + 0.24 * x * reach, 0.58 + 0.23 * z * reach);
      const v = (0.35 + 0.42 * root + 0.09 * Math.sin(9 * a)) * (j === 4 ? 0.44 : 1);
      colors.push(v, v * 0.83, v * 0.64, 1);
      if (i && j) {
        const d = start + j * (sides + 1) + i,
          b = d - sides - 1;
        indices.push(b - 1, b, d - 1, b, d, d - 1);
      }
    }
  }
}
