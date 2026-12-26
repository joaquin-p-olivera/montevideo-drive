// Keep the first segment ending at or beyond s, even on a shared vertex.
// A walker moves only centimetres per step. Search from its previous
// segment, correcting for reversals, resets and path changes.
export function walkSegment(p) {
  const lengths = p.path.lengths;
  let i = Math.min(p.segment ?? 1, lengths.length - 1);
  while (i > 1 && lengths[i - 1] >= p.s) i--;
  while (i < lengths.length - 1 && lengths[i] < p.s) i++;
  return (p.segment = i);
}

// The entire segment must miss the padded window. Include the walker's
// lateral offset on both axes before rejecting an interpolated pose.
export function outsideWindow(p, i, eye, padding) {
  const a = p.path.pts[i - 1],
    b = p.path.pts[i];
  const reach = padding + Math.abs(p.side) + 1e-6;
  return (
    (a[0] > eye.x + reach && b[0] > eye.x + reach) ||
    (a[0] < eye.x - reach && b[0] < eye.x - reach) ||
    (a[1] > -eye.z + reach && b[1] > -eye.z + reach) ||
    (a[1] < -eye.z - reach && b[1] < -eye.z - reach)
  );
}
