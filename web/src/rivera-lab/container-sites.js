// Survey metres. Last two values are local slopes fitted to sidewalk heights
// under the four wheels (±0.72, ±0.45). Keep the long axis along the curb.
const rambla = [69.54, -13.03, 9.541, 2.2108, 0.07, -0.059];
const facade = [146.68, 168.27, 7.435, 2.2118, 0.012, 0.022];
const near = ([x, y], east, north) => Math.hypot(x - east, y - north) < 0.05;

// Match the bad survey points, never their export order. Safe to call on
// either the original inventory or the district's already corrected rows.
export function containerSites(rows) {
  let placed = rows.some((row) => near(row, rambla[0], rambla[1]));
  return rows.flatMap((row) => {
    if (near(row, 63.22, -19.67) || near(row, 61.37, -17.11)) {
      if (placed) return [];
      placed = true;
      return [rambla.slice()];
    }
    if (near(row, 143.52, 163.42)) return [facade.slice()];
    return [row];
  });
}
