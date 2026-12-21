// An experimental road centreline, in EPSG:5382 metres. The municipal street
// surfaces do not encode legal directions. Positive lateral is right when
// travelling from the first point towards the end of this guided drive.
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
function segment(stations, s) {
  let lo = 0,
    hi = stations.length - 1;
  while (lo + 1 < hi) {
    const m = (lo + hi) >> 1;
    if (stations[m] <= s) lo = m;
    else hi = m;
  }
  return lo;
}

export function createRoute({ points }) {
  if (
    !Array.isArray(points) ||
    points.length < 2 ||
    !points.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
  ) {
    throw Error('Invalid centreline');
  }
  const n = points.length,
    stations = new Float64Array(n);
  const directions = [];
  for (let i = 1; i < n; i++) {
    const dx = points[i][0] - points[i - 1][0],
      dy = points[i][1] - points[i - 1][1];
    const d = Math.hypot(dx, dy);
    if (d < 0.001) throw Error('Duplicate route point');
    stations[i] = stations[i - 1] + d;
    directions.push([dx / d, dy / d]);
  }
  const length = stations[n - 1];
  // Unwrap westbound turns through ±π before interpolating neighbouring
  // headings. This also avoids lateral jumps at vertices and sector seams.
  const headings = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const [a, b] = directions[Math.max(i - 1, 0)],
      [c, d] = directions[Math.min(i, n - 2)];
    const angle = Math.atan2(b + d, a + c),
      prev = headings[i - 1] ?? 0;
    headings[i] = prev + Math.atan2(Math.sin(angle - prev), Math.cos(angle - prev));
  }
  function at(table, s) {
    const q = clamp(s, 0, length),
      i = segment(stations, q);
    return table[i] + ((table[i + 1] - table[i]) * (q - stations[i])) / (stations[i + 1] - stations[i]);
  }
  function sample(s, lateral = 0) {
    s = clamp(s, 0, length);
    const i = segment(stations, s),
      [x, y] = points[i],
      [dx, dy] = directions[i];
    const heading = at(headings, s),
      delta = s - stations[i];
    return {
      x: x + dx * delta + Math.sin(heading) * lateral,
      y: y + dy * delta - Math.cos(heading) * lateral,
      heading,
      s,
    };
  }
  function project(x, y) {
    let best = Infinity,
      s = 0;
    for (let i = 0; i < n - 1; i++) {
      const a = x - points[i][0],
        b = y - points[i][1],
        dir = directions[i];
      const along = clamp(a * dir[0] + b * dir[1], 0, stations[i + 1] - stations[i]);
      const squared = (a - along * dir[0]) ** 2 + (b - along * dir[1]) ** 2;
      if (squared < best) {
        s = stations[i] + along;
        best = squared;
      }
    }
    const p = sample(s);
    return {
      s,
      distance: Math.sqrt(best),
      heading: p.heading,
      lateral: (x - p.x) * Math.sin(p.heading) - (y - p.y) * Math.cos(p.heading),
    };
  }

  // Manoeuvres come from sustained changes in the tangent, not tile IDs.
  const turns = [];
  const speeds = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = stations[i];
    const angle = at(headings, s + 13) - at(headings, s - 13);
    if (Math.abs(angle) > Math.PI / 9) {
      const last = turns.at(-1);
      if (!last || s - last.s > 30 || angle * last.angle < 0) turns.push({ s, angle });
      else if (Math.abs(angle) > Math.abs(last.angle)) Object.assign(last, { s, angle });
    }
    const curvature = Math.abs(at(headings, s + 4) - at(headings, s - 4)) / 8;
    speeds[i] = clamp(Math.sqrt(3 / Math.max(0.001, curvature)), 4, 18);
  }
  function turn(s) {
    const t = turns.find((t) => t.s >= s - 2);
    if (!t) return { direction: 'finish', distance: Math.max(0, length - s), angle: 0 };
    return { direction: t.angle > 0 ? 'left' : 'right', distance: Math.max(0, t.s - s), angle: t.angle };
  }
  // Advisory speeds for the driving assist. Propagate bend limits upstream
  // so braking starts before the corner rather than on the apex.
  for (let i = n - 2; i >= 0; i--) {
    speeds[i] = Math.min(speeds[i], Math.sqrt(speeds[i + 1] ** 2 + 6 * (stations[i + 1] - stations[i])));
  }
  const speedLimit = (s) => at(speeds, s);

  // Small oncoming fleet with stable slots. Its clock is independent of
  // sector loading. Hide both ends of each life before recycling a slot.
  const count = Math.floor(length / 145),
    speed = 9;
  function traffic(timeSeconds) {
    const result = [];
    for (let id = 0; id < count; id++) {
      const d = ((id + 0.5) * length) / count + timeSeconds * speed;
      const s = length - (((d % length) + length) % length);
      const p = sample(s, -1.4);
      result.push({
        ...p,
        id,
        speed,
        heading: p.heading + Math.PI,
        alpha: clamp((Math.min(s, length - s) - 3) / 12, 0, 1),
      });
    }
    return result;
  }
  return { length, points, sample, project, turn, speedLimit, traffic };
}
