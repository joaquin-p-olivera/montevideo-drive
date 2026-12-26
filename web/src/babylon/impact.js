// Traffic uses east/north metres. Keep hit information independent of render slots.
export function contact(p, body, speed, dt) {
  if (!body || Math.abs(speed) < 0.65 || !Number.isFinite(speed)) return;
  const x = p.x - body.x,
    y = p.y - body.y;
  if (
    Math.abs(x) > body.half + body.width + Math.abs(speed) * dt + 1 ||
    Math.abs(y) > body.half + body.width + Math.abs(speed) * dt + 1
  )
    return;
  const c = Math.cos(body.heading),
    s = Math.sin(body.heading);
  const sign = Math.sign(speed);
  const forward = (x * c + y * s) * sign;
  const side = y * c - x * s;
  const closing = Math.abs(speed) - sign * (p.vx * c + p.vy * s);
  const gap = forward - body.half;
  // Sweep the bumper between samples. Ignore cars already moving away.
  if (!(closing > 0.55 && gap <= 0.23 && gap >= -0.32 - closing * Math.min(dt, 0.15))) return;
  const lateral = side + (p.vy * c - p.vx * s) * Math.min(0, gap / closing);
  if (Math.abs(lateral) > body.width + 0.19) return;
  const offset = Math.max(-1, Math.min(1, lateral / body.width));
  const deflect = offset * 0.68;
  const strength = Math.min(16, closing * (1 - 0.32 * offset ** 4));
  return {
    speed: strength,
    offset,
    dx: c * sign - s * deflect,
    dz: -s * sign - c * deflect,
    duration: strength < 2.8 ? 1.35 : 4.3 + strength * 0.07,
  };
}

export function impacts(frame, driver, traffic, time, dt) {
  for (const p of frame) {
    if (p.hit && time - p.hit.time >= p.hit.duration) p.hit = null;
    if (p.hit || time < p.blockedUntil || dt <= 0 || dt > 0.5) continue;
    let hit = contact(p, driver, traffic.player?.v, dt);
    for (const car of traffic.cars) {
      const candidate = contact(p, car.body, car.v, dt);
      if (candidate && (!hit || candidate.speed > hit.speed)) hit = candidate;
    }
    if (hit) {
      p.hit = { ...hit, time, x: p.x, y: p.y };
      p.blockedUntil = time + hit.duration + 0.65;
    }
  }
}

export function witness(p, frame, time) {
  if (p.hit || p.priority >= 4) return;
  for (const { hit } of frame) {
    if (!hit || hit.speed < 2.8) continue;
    const dx = hit.x - p.x,
      dy = hit.y - p.y,
      d = Math.hypot(dx, dy);
    const age = time - hit.time;
    if (d > 8 || age < 0.14 + d * 0.035 || age > 2.2) continue;
    const a = Math.atan2(dy, dx) - p.yaw;
    Object.assign(p, {
      kind: 'accident',
      priority: 4,
      direction: Math.max(-1.1, Math.min(1.1, Math.atan2(Math.sin(a), Math.cos(a)))),
      distance: d,
      source: 'walker',
    });
    return;
  }
}

// The GE walker can travel several metres while the body is on the ground.
// Hold the visual anchor at impact, then approach the live route at a bounded
// speed. The simulation cursor, odometer and traffic rules stay untouched.
export function rejoin(slot, walker, hit, time, height) {
  const pos = slot.mesh.position;
  let trail = slot.trail;
  if (trail && (trail.walker !== walker || time < trail.time || time - trail.time > 0.5))
    trail = slot.trail = null;
  if (hit && hit.speed >= 2.8 && hit !== trail?.hit) {
    trail = slot.trail = {
      walker,
      hit,
      time,
      x: pos.x,
      z: pos.z,
      base: pos.y,
      still: { travel: walker.travel, speed: 0 },
    };
  }
  if (!trail) return walker;
  const dt = time - trail.time;
  trail.time = time;
  const stopped = time < trail.hit.time + trail.hit.duration - 0.85;
  const dx = pos.x - trail.x,
    dz = pos.z - trail.z;
  const distance = Math.hypot(dx, dz);
  const step = Math.max(2.5, (walker.speed ?? 1.3) + 0.95) * dt;
  if (!stopped && distance <= step) {
    if (!hit) slot.trail = null;
    return walker;
  }
  if (!stopped && distance > 0) {
    trail.x += (dx * step) / distance;
    trail.z += (dz * step) / distance;
  }
  pos.x = trail.x;
  pos.z = trail.z;
  const ground = height?.(pos.x, pos.z);
  pos.y = Number.isFinite(ground) ? ground : trail.base;
  return stopped ? trail.still : walker;
}
