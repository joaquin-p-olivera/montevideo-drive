// Shared by routing and curbside placement. Direction is relative to the
// exported pts array, so two carriageways of one avenue may differ.
const limits = new Map([
  ['AV GRAL RIVERA', 45],
  ['AV MCAL FRANCISCO SOLANO LOPEZ', 45],
  ['RBLA REPUBLICA DE CHILE', 60],
  ['BV JOSE BATLLE Y ORDOÑEZ', 60],
]);

export function streetRules(segment) {
  const name = segment.name || null;
  const explicit = Number.isFinite(segment.speed_kmh) && segment.speed_kmh > 0;
  // Legacy two_way can be a geometry heuristic. In particular, false
  // does not establish which end is the legal entrance to the street.
  const direction = ['both', 'forward', 'reverse'].includes(segment.direction)
    ? segment.direction
    : 'unknown';
  return {
    name,
    direction,
    speedKmh: explicit ? segment.speed_kmh : (limits.get(name) ?? 45),
    speedSource: explicit ? 'segment' : limits.has(name) ? 'street' : 'default',
  };
}

// Null means the survey does not establish a legal direction here.
export function allowsTravel(rules, forward) {
  if (rules.direction === 'unknown') return null;
  return rules.direction === 'both' || rules.direction === (forward ? 'forward' : 'reverse');
}

// Keep the surveyed parking position and axis. Only flip parallel cars
// when the nearest curb is unambiguous and its direction is documented.
export function orientParked(cars, network) {
  const spans = [];
  for (const segment of network) {
    const { direction } = streetRules(segment);
    for (let i = 1; i < segment.pts.length; i++) {
      const [x, y] = segment.pts[i - 1],
        [u, v] = segment.pts[i];
      const length = Math.hypot(u - x, v - y);
      if (length < 0.1) continue;
      spans.push({
        x,
        y,
        length,
        dx: (u - x) / length,
        dy: (v - y) / length,
        width: segment.width,
        direction,
      });
    }
  }
  return cars.map((car) => {
    const [x, y, z, angle, ...rest] = car;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    let closest = Infinity,
      runner = Infinity,
      flip = false;
    for (const p of spans) {
      const a = x - p.x,
        b = y - p.y,
        dot = c * p.dx + s * p.dy;
      if (Math.abs(dot) < 0.94) continue;
      const along = a * p.dx + b * p.dy;
      if (along < 0 || along > p.length) continue;
      const right = a * p.dy - b * p.dx,
        distance = Math.abs(right);
      if (distance > p.width / 2 + 0.6 || distance < 1.3) continue;
      if (distance >= closest) {
        runner = Math.min(runner, distance);
        continue;
      }
      runner = closest;
      closest = distance;
      const forward = p.direction === 'both' ? right > 0 : p.direction === 'forward';
      flip = p.direction !== 'unknown' && forward !== dot > 0;
    }
    return flip && runner - closest > 1 ? [x, y, z, angle + (angle > 0 ? -Math.PI : Math.PI), ...rest] : car;
  });
}

// Reserve a boarding space for a 12 m bus, allowing another 2 m for
// the end of a parked vehicle. +X in the stop frame points off the curb.
// This is a rendering clearance, not a surveyed no-parking restriction.
export function blocksBusStop([x, y, , angle], stops) {
  return stops.some(([sx, sy, , heading]) => {
    const dx = x - sx,
      dy = y - sy;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) return false;
    const c = Math.cos(heading),
      s = Math.sin(heading);
    const across = c * dx + s * dy;
    return (
      across > 0 &&
      across < 5.25 &&
      Math.abs(c * dy - s * dx) < 8 &&
      Math.abs(Math.cos(heading - angle)) < 0.35
    );
  });
}
