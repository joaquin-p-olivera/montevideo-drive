import { vehicleAhead } from './pedestrian-crossings.mjs';

// Only a threat to a stationary pedestrian warrants overriding GE's normal
// yield. Work in the vehicle frame, including negative speeds in reverse.
function threat(x, y, pos, heading, speed, body, horn, best) {
  const dx = x - pos.x,
    dy = y - pos.y;
  const range = Math.abs(speed) * 1.5 + body.radius + 1;
  if (Math.abs(dx) > range || Math.abs(dy) > range) return best;
  const c = Math.cos(heading),
    s = Math.sin(heading);
  const gap = (dx * c + dy * s) * (speed < 0 ? -1 : 1) - body.half;
  const across = dy * c - dx * s;
  if (gap < 0 || Math.abs(across) > body.width + 0.45) return best;
  const eta = gap / Math.abs(speed);
  if (horn && gap < 1 && Math.abs(speed) < 0.8) {
    if (!best) return { c, s, across, width: body.width, eta: Infinity, slow: true };
  } else if (Math.abs(speed) >= 0.8 && eta <= 1.5 && (!best || eta < best.eta))
    return { c, s, across, width: body.width, eta, slow: Math.abs(speed) < 3 };
  return best;
}

// Never cross a corner or a signal gate on an escape step. Inside the
// straight marked crossing the half-metre elevation samples aren't corners.
function withinRoute(p, delta, c, s) {
  const { lengths, pts, dir, start, end } = p.path;
  const target = p.s + delta;
  if (target < 0 || target > lengths.at(-1)) return false;
  if (dir) {
    for (const gate of [lengths[start], lengths[end]]) {
      if ((p.s - gate) * (target - gate) <= 0) return false;
    }
  }
  // Buceo subdivides long pavements at 1.5 m. Only pass straight samples.
  const step = Math.sign(delta);
  for (let i = p.segment; step > 0 ? lengths[i] < target : lengths[i - 1] > target;) {
    i += step;
    const [x, y] = pts[i - 1],
      [u, v] = pts[i];
    if ((u - x) * c + (v - y) * s < (lengths[i] - lengths[i - 1]) * 0.99999) return false;
  }
  return true;
}

function clear(p, companion, q, c, s, delta, speed, traffic, people) {
  const sign = Math.sign(delta),
    seconds = Math.abs(delta) / speed;
  for (const walker of companion ? [p, companion] : [p]) {
    const x = q.x - s * walker.side,
      y = q.y + c * walker.side;
    if (
      vehicleAhead(traffic, x, y, sign * speed * c, sign * speed * s, seconds) ||
      vehicleAhead(traffic, x + delta * c, y + delta * s, 0, 0, seconds + 0.25)
    )
      return false;
    for (const other of people) {
      if (
        other === p ||
        other === companion ||
        other.path !== p.path ||
        Math.abs(other.side - walker.side) >= 0.65
      )
        continue;
      const ahead = (other.s - p.s) * sign;
      if (ahead >= 0 && ahead < Math.abs(delta) + 0.65) return false;
    }
  }
  return true;
}

export function evade(p, dt, q, traffic, index, companion, people, horn) {
  const c = Math.cos(q.h),
    s = Math.sin(q.h);
  if (!p.escape) {
    let best;
    const player = traffic.player;
    for (let walker = p; walker; walker = walker === p ? companion : null) {
      const x = q.x - s * walker.side,
        y = q.y + c * walker.side;
      if (player?.mesh.visible && !player.parked)
        best = threat(x, y, player.pos, player.heading, player.v, player.vehicleShape, horn, best);
      for (const car of index ? index.candidates(x) : traffic.cars) {
        const b = car.body;
        if (b) best = threat(x, y, b, b.heading, car.v, b, false, best);
      }
    }
    if (!best) return false;
    const lateral = (s * best.c - c * best.s) * p.dir;
    if (Math.abs(lateral) < 0.65) return false;
    const back = best.across * lateral < 0;
    const speed = back ? 1.7 : best.slow ? 1.85 : 3.25;
    const distance = (best.width + 0.76 - Math.abs(best.across)) / Math.abs(lateral);
    const delta = distance * p.dir * (back ? -1 : 1);
    if (distance / speed > best.eta || !withinRoute(p, delta, c, s)) return false;
    p.escape = { target: p.s + delta, speed, back };
  }
  const { target, speed } = p.escape;
  const delta = target - p.s;
  if (!clear(p, companion, q, c, s, delta, speed, traffic, people)) {
    p.escape = null;
    return false;
  }
  p.s += Math.sign(delta) * Math.min(Math.abs(delta), speed * dt);
  if (Math.abs(target - p.s) < 1e-6) {
    p.escape = null;
    p.pause = Math.max(p.pause, 0.35 + 0.04 * p.phase);
  }
  return true;
}
