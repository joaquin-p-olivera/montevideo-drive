// A second, lower layer of branching leaf fans follows the crown's local
// horizon. The main sprays overlap at the apex but leave large tangential
// gaps between forks at driver height. Keep alternating gaps for sky.
export function lowerCrown(data, near) {
  const { positions: p, normals: n, uvs, colors, indices } = data;
  const base = p.length / 3;
  // Give the exposed rim a scalloped outline shared by both LODs.
  for (let i = 0; i < base; i++) {
    const x = p[3 * i],
      y = p[3 * i + 1],
      z = p[3 * i + 2];
    const r = Math.hypot(x, z);
    if (!r) continue;
    const angle = Math.atan2(z, x);
    const pocket = 0.5 + 0.3 * Math.cos(5 * angle + y) + 0.2 * Math.sin(8 * angle - 1.4 * y);
    // Broad gaps between leaders, smaller warm clusters on their exposed tips.
    // Use position, never vertex order, to keep both tiers in phase.
    const leader = 0.5 + 0.5 * Math.sin(angle * 3 + 0.84 * y + Math.sin(5 * angle));
    const shrink = 1 - (0.17 * pocket + 0.17 * leader * leader) * Math.min(r, 1);
    p[3 * i] *= shrink;
    p[3 * i + 2] *= shrink;
    p[3 * i + 1] = Math.max(-1, Math.min(1, y + 0.21 * r * (0.4 - pocket)));
    const shade = 0.74 + 0.22 * (1 + y) - 0.17 * pocket;
    const sun = (0.5 + 0.5 * Math.cos(6 * x + 4 * z - 3 * y)) * (1 - 0.45 * leader);
    colors[4 * i] *= shade * (0.88 + 0.82 * sun);
    colors[4 * i + 1] *= (shade + 0.04) * (1.04 + 0.32 * sun);
    colors[4 * i + 2] *= (shade + 0.1) * (1.17 - 0.32 * sun);
  }
  for (let arm = 0; arm < 9; arm++) {
    const az = 2.4 * arm;
    const tip = -0.22 - 0.34 * (0.5 + 0.5 * Math.sin(3.1 + arm * 5.7));
    const reach = 0.74 + 0.18 * Math.sin(arm * 4.3);
    const direction = Math.sign(Math.sin(az + 1.1));
    for (let fan = 0; fan < (near ? 3 : 1); fan++) {
      const first = p.length / 3;
      const a = az + 0.27 * fan * direction;
      const c = Math.cos(a),
        s = Math.sin(a);
      for (const u of [-1, 0, 1]) {
        for (const t of [0, 1]) {
          const spread = (0.16 + 0.1 * t) * u;
          const radial = reach - 0.35 * (1 - t) - 0.038 * fan - 0.056 * u * u;
          const y = tip + 0.42 * (1 - t) + 0.115 * fan - 0.093 * u * u + 0.055 * u * direction;
          p.push(c * radial - s * spread, y, s * radial + c * spread);
          const up = 0.24 + 0.34 * (1 - t) + 0.16 * u;
          const len = Math.hypot(1, up);
          n.push(c / len, up / len, s / len);
          uvs.push(0.5 + 0.5 * u, 1 - t);
          const light = 0.61 + 0.16 * t + 0.12 * fan + 0.055 * Math.sin(az);
          colors.push(light * 1.08, light, light * 0.82, 1);
        }
      }
      for (const k of [first, first + 2]) indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
}

// The source stem begins 20 cm below the soil and meets its first
// branch ring at 6.5% of tree height. Bury the collar skirt and tuck
// the upper ring inside the stem. Duplicate the UV seam only.
export function rootCollar({ positions, normals, uvs, indices }) {
  const start = positions.length / 3;
  const sides = 14;
  const rings = [
    [0, 0.151, 0.04],
    [0.023, 0.113, 0.021],
    [0.042, 0.088, 0.007],
    [0.06, 0.06, 0],
  ];
  for (const [j, [height, radius, rib]] of rings.entries()) {
    for (let i = 0; i <= sides; i++) {
      const az = (i * 2 * Math.PI) / sides;
      const gain = 0.5 + 0.34 * Math.cos(5 * az) + 0.16 * Math.sin(3 * az);
      const r = radius + rib * gain;
      const x = Math.cos(az),
        z = Math.sin(az);
      positions.push(x * r + (0.014 * height) / 0.065, height, z * r);
      const slope = (j === 0 ? 1.98 : 1.29) + 0.46 * gain;
      const len = Math.hypot(1, slope);
      normals.push(x / len, slope / len, z / len);
      uvs.push(i / sides, (height * 10) / 1.4);
      if (j && i) {
        const c = start + j * (sides + 1) + i,
          a = c - sides - 2;
        indices.push(a, c - 1, a + 1, c - 1, c, a + 1);
      }
    }
  }
}
