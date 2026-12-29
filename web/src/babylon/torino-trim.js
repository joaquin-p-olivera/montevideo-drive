// Seal the roof only. The original intake, including all six blades,
// stays visible at every distance where the Torino mesh is drawn.
export function roofSeal(ctx, panel) {
  // Continuous satin seal between the curved visor and the roof skin.
  ctx.fillStyle = '#414954';
  ctx.fillRect(0, 528, 2048, 128);
  ctx.fillStyle = '#bfc3c6';
  ctx.fillRect(0, 572, 2048, 36);
  let k = panel.positions.length / 3;
  for (let i = 0; i <= 24; i++, k += 2) {
    const t = 1 - i / 12;
    const z = t * 1.006;
    const bend = Math.max(0, Math.abs(z) - 0.35) ** 2;
    for (const top of [0, 1]) {
      panel.positions.push(5.684 - 0.205 * bend - top * 0.013, 3.125 - 0.068 * bend + top * 0.059, z);
      panel.uvs.push((1024 - 920 * t) / 2048, 1 - (624 - top * 66) / 1024);
    }
    if (i) panel.indices.push(k - 2, k, k - 1, k, k + 1, k - 1);
  }
}
