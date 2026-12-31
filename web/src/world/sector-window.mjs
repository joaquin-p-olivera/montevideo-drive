// Survey triangles can cross cell boundaries. Index the full extent once,
// then intersect the nearby buckets with the exact circular view in metres.
const cell = (m) => Math.floor(m / 128);
function visit([w, s, e, n], fn) {
  const left = cell(w),
    right = cell(e),
    bottom = cell(s),
    top = cell(n);
  if (
    ![left, right, bottom, top].every(Number.isSafeInteger) ||
    w > e ||
    s > n ||
    (right - left + 1) * (top - bottom + 1) > 4096
  )
    throw RangeError('Invalid sector extent');
  for (let x = left; x <= right; x++) for (let y = bottom; y <= top; y++) fn(x + ',' + y);
}

export function sectorIndex(index) {
  const buckets = new Map();
  for (const tile of index) {
    visit(tile.bounds, (key) => {
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(tile);
    });
  }
  return (x, y, radius) => {
    const nearby = new Set();
    visit([x - radius, y - radius, x + radius, y + radius], (key) => {
      for (const tile of buckets.get(key) ?? []) nearby.add(tile);
    });
    const hits = [];
    for (const tile of nearby) {
      const [w, s, e, n] = tile.bounds;
      const distance = Math.hypot(Math.max(0, w - x, x - e), Math.max(0, s - y, y - n));
      if (distance <= radius) hits.push({ tile, distance });
    }
    return hits.sort((a, b) => a.distance - b.distance);
  };
}
