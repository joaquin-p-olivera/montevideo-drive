// The double yellow ends at the start of the ribbed separator. The
// surveyed paint is a triangle soup with long, thin faces, so dropping
// entire triangles here would leave spikes in the approach.
export const railStart = [-230.32, -201.78];

export function approachPaint(arrays) {
  const { mark_pos: pos, mark_col: colors } = arrays;
  const result = [],
    tones = [];
  const distance = ([x, y]) => x - railStart[0] + y - railStart[1];
  for (let i = 0; i < pos.length; i += 9) {
    const x = pos[i],
      y = pos[i + 1],
      yellow = colors[i / 3];
    if (x < -240 || x > -217 || y < -213 || y > -182.5) {
      for (let k = i; k < i + 9; k++) result.push(pos[k]);
      tones.push(colors[i / 3], colors[i / 3 + 1], colors[i / 3 + 2]);
      continue;
    }
    // The single-lane branches have no longitudinal dashed lines.
    // Keep both transverse rows north of the splitter.
    if (!yellow) continue;
    const tri = [0, 3, 6].map((k) => Array.from(pos.subarray(i + k, i + k + 3)));
    const clipped = [];
    for (let j = 0; j < 3; j++) {
      const a = tri[j],
        b = tri[(j + 1) % 3],
        d = distance(a),
        e = distance(b);
      if (d <= 0) clipped.push(a);
      if (d * e < 0) clipped.push(a.map((v, k) => v + ((b[k] - v) * d) / (d - e)));
    }
    for (let j = 2; j < clipped.length; j++) {
      result.push(...clipped[0], ...clipped[j - 1], ...clipped[j]);
      tones.push(yellow, yellow, yellow);
    }
  }
  return { ...arrays, mark_pos: Float32Array.from(result), mark_col: Uint8Array.from(tones) };
}
