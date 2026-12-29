// Only cut complete two-triangle wall strips. Any roof step, missing
// triangle or altered triangulation keeps its original municipal mesh.
export function strip(a, i) {
  const p = a.wall_pos,
    j = 3 * i;
  if (a.wall_bld[i] !== a.wall_bld[i + 3]) return false;
  for (let k = 0; k < 3; k++) {
    if (p[j + k] !== p[j + 9 + k] || p[j + 6 + k] !== p[j + 12 + k]) return false;
    if (k < 2 && (p[j + k] !== p[j + 15 + k] || p[j + 3 + k] !== p[j + 6 + k])) return false;
  }
  return Math.min(p[j + 2], p[j + 5]) - Math.max(p[j + 8], p[j + 17]) > 2.4;
}
