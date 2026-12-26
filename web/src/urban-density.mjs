// Applied once to reset poses. Keep the seeded pool order within each group
// and after selection so the simulation consumes no extra random numbers.
function select(pool, target, priority, reserved = 0) {
  if (target >= pool.length || target <= reserved) return pool.slice(0, target);
  const main = [],
    local = [];
  for (let i = reserved; i < pool.length; i++) {
    (priority(pool[i]) ? main : local).push(i);
  }
  // Allow twice the relative weight for avenues while retaining local traffic.
  const count = target - reserved;
  const quota = Math.min(
    main.length,
    Math.round((count * 2 * main.length) / (2 * main.length + local.length))
  );
  const keep = new Set([...main.slice(0, quota), ...local.slice(0, count - quota)]);
  return pool.filter((_, i) => i < reserved || keep.has(i));
}

function arterial(edge) {
  return /^(AV|AVENIDA|BV|BVAR|RBLA|RAMBLA)\b/i.test(edge.rules.name);
}

function nearAvenue({ path, s }, avenues) {
  // Sample the actual start along the sidewalk, not the first end of the block.
  const { pts, lengths } = path;
  let i = 1;
  while (i < lengths.length - 1 && lengths[i] < s) i++;
  const [x, y] = pts[i - 1],
    [u, v] = pts[i];
  const f = (s - lengths[i - 1]) / Math.max(1e-6, lengths[i] - lengths[i - 1]);
  const px = x + (u - x) * f,
    py = y + (v - y) * f;
  return avenues.some(({ a, b }) => {
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const t = Math.min(1, Math.max(0, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return (px - a.x - t * dx) ** 2 + (py - a.y - t * dy) ** 2 <= 20 ** 2;
  });
}

export function urbanDensity(cars, people, limits, options) {
  options ??= {};
  const hour = options.hour;
  const timed = Number.isFinite(hour) && hour >= 0 && hour <= 24;
  const night = timed && (hour < 6 || hour >= 22);
  const rush = timed && ((hour >= 7 && hour < 10) || (hour >= 17 && hour < 20));
  const result = {
    cars: cars.slice(0, options.cars ?? limits.cars),
    people: people.slice(0, options.people ?? limits.people),
  };
  if (!night && !rush) return result;
  if (options.cars == null) {
    result.cars = select(cars, Math.round(result.cars.length * (night ? 0.45 : 1)), (c) => arterial(c.edge));
  }
  if (options.people == null) {
    const avenues = [...new Set(cars.map((c) => c.edge).filter(arterial))];
    // Keep the authored storefront and crossing starts.
    const reserved = Math.min(11, result.people.length);
    const target = Math.max(reserved, Math.round(result.people.length * (night ? 0.25 : 1)));
    result.people = select(people, target, (p) => nearAvenue(p, avenues), reserved);
  }
  return result;
}
