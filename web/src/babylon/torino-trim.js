// The six intake blades on 027 are only ~10 mm high. At road distance
// they alternate between uncovered and fully lit pixels. Use the unused
// lower half of the destination atlas for an area-filtered representation.
// The other signs must not bleed into its mip levels.
export function frontTrim(ctx, panel) {
  function strip(steps, point) {
    let k = panel.positions.length / 3;
    for (let i = 0; i <= steps; i++, k += 2) {
      for (const top of [0, 1]) {
        const [x, y, z, u, v] = point(1 - (2 * i) / steps, top);
        panel.positions.push(x, y, z);
        panel.uvs.push(u / 2048, 1 - v / 1024);
      }
      if (i) panel.indices.push(k - 2, k, k - 1, k, k + 1, k - 1);
    }
  }
  // Continuous satin seal between the curved visor and the roof skin.
  ctx.fillStyle = '#414954';
  ctx.fillRect(0, 528, 2048, 128);
  ctx.fillStyle = '#bfc3c6';
  ctx.fillRect(0, 572, 2048, 36);
  strip(24, (t, top) => {
    const z = t * 1.006;
    const bend = Math.max(0, Math.abs(z) - 0.35) ** 2;
    return [
      5.684 - 0.205 * bend - top * 0.013,
      3.125 - 0.068 * bend + top * 0.059,
      z,
      1024 - 920 * t,
      624 - top * 66,
    ];
  });

  const solid = panel.indices.length;
  ctx.fillStyle = '#030407';
  ctx.fillRect(0, 656, 2048, 368);
  // Project the supports and blade centres at their measured heights on
  // the donor. Keep the same dark gaps as the close mesh at the handoff.
  ctx.fillStyle = '#717b83';
  for (const side of [-1, 1]) {
    for (const [offset, slope, width] of [
      [193, 0.23, 12],
      [745, 1.35, 22],
    ]) {
      ctx.save();
      ctx.transform(1, 0, -side * slope, 1, 1024 + side * offset, 686);
      ctx.fillRect(-width / 2, 0, width, 300);
      ctx.restore();
    }
  }
  for (const height of [1.196, 1.163, 1.131, 1.1, 1.065, 1.034]) {
    const y = Math.round(986 - (height - 1.021) * (300 / 0.194)) - 9;
    ctx.fillStyle = '#485058';
    ctx.fillRect(0, y, 2048, 18);
    ctx.fillStyle = '#97a1a9';
    ctx.fillRect(0, y, 2048, 13);
    ctx.fillStyle = '#c5cbd0';
    ctx.fillRect(0, y, 2048, 3);
  }
  // Follow the flare of the intake without stretching its horizontal bars.
  strip(16, (t, top) => {
    const z = t * (top ? 0.763 : 0.409);
    return [5.891 - 0.055 * z * z, 1.021 + 0.194 * top + 0.022 * z * z, z, 1024 - 1160 * z, 986 - 300 * top];
  });
  return solid;
}

// Hysteresis keeps the original 3D blades for close inspection.
export function filteredIntake(filtered, distanceSquared) {
  return distanceSquared > (filtered ? 3.4 : 4.2) ** 2;
}
