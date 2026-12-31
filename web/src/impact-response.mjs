import { damageAt } from './crash-damage.mjs';

// Tangential span of the support feature of a rectangle. Intersect the
// two spans so a centred bumper hit doesn't produce fictitious torque.
function support(body, angle, nx, ny, direction) {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const a = nx * c + ny * s,
    b = ny * c - nx * s;
  const along = Math.abs(a) > 0.001,
    across = Math.abs(b) > 0.001;
  const center =
    direction * ((along ? -b * Math.sign(a) * body.half : 0) + (across ? a * Math.sign(b) * body.width : 0));
  const radius = (along ? 0 : Math.abs(b) * body.half) + (across ? 0 : Math.abs(a) * body.width);
  return [center - radius, center + radius];
}
const inertia = (b) => (b.mass * (b.half * b.half + b.width * b.width)) / 3;
const clamp = (x, r) => Math.max(-r, Math.min(r, x));

export class ImpactResponse {
  constructor() {
    this.reset();
  }
  reset() {
    this.damage = undefined;
    this.spin = this.side = this.energy = this.scrape = this.jolt = 0;
  }
  // Resolve both the player sweep and an NPC arriving between player ticks.
  strike({ other, nx, ny, shape }, x, y, heading, speed) {
    const driver = other.driver;
    const free = driver && !driver.bus && !(driver.wait > 0) && !driver.transmission;
    const c = Math.cos(heading),
      s = Math.sin(heading),
      long = nx * c + ny * s,
      lat = ny * c - nx * s;
    const dx = other.x - x,
      dy = other.y - y,
      offset = dy * nx - dx * ny;
    const [lo, hi] = support(shape, heading, nx, ny, 1);
    const [a, b] = support(other, other.heading, nx, ny, -1);
    const arm = -(Math.max(lo, offset + a) + Math.min(hi, offset + b)) * 0.5;
    const lever = arm + offset;
    const u = Math.cos(other.heading),
      v = Math.sin(other.heading);
    const drift = driver?.deflection;
    const approach =
      speed * long +
      this.side * lat +
      arm * this.spin -
      (driver?.v ?? 0) * (nx * u + ny * v) -
      (drift ? drift.vx * nx + drift.vy * ny + lever * drift.omega : 0);
    if (approach <= 0) return speed;
    const inverse =
      1 / shape.mass +
      (arm * arm) / inertia(shape) +
      (free ? 1 / other.mass + (lever * lever) / inertia(other) : 0);
    const impulse = (approach * (free && approach > 2 ? 1.14 : 1)) / inverse;
    const change = impulse / shape.mass;
    this.side = clamp(this.side - change * lat, 14);
    this.spin = clamp(this.spin - (impulse * arm) / inertia(shape), 3.5);
    const reach = shape.half * Math.abs(long) + shape.width * Math.abs(lat);
    const slide = Math.abs(speed * lat);
    this.damage = damageAt(this.damage, long * reach + lat * arm, long * arm - lat * reach, change, slide, {
      x: long,
      z: -lat,
    });
    this.pulse(change, slide);
    if (free) {
      const d = (driver.deflection ??= { x: 0, y: 0, yaw: 0, vx: 0, vy: 0, omega: 0 });
      const gain = impulse / other.mass;
      // Send forward momentum through the lane controller. Resolve the
      // remaining velocity and yaw outside it, without rewinding the route.
      const forward = Math.max(-driver.v, gain * (nx * u + ny * v));
      driver.v += forward;
      d.vx += nx * gain - u * forward;
      d.vy += ny * gain - v * forward;
      d.omega = clamp(d.omega + (impulse * lever) / inertia(other), 3.5);
    }
    return Math.max(-7, Math.min(42, speed - change * long));
  }
  wall(hit, x, y, angle, speed, after) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const dx = hit.x - x,
      dy = hit.y - y;
    const lateral = (hit.ny ?? 0) * c - (hit.nx ?? 0) * s;
    const a = Number.isFinite(dx) ? dx * c + dy * s : Math.abs(lateral) > 0.82 ? 0 : Math.sign(speed) * 2.16;
    const b = Number.isFinite(dy) ? dx * s - dy * c : -lateral * 0.9;
    const normal = Math.sqrt(Math.max(0, speed * speed - after * after));
    this.damage = damageAt(this.damage, a, b, normal, Math.abs(after), {
      x: (hit.nx ?? 0) * c + (hit.ny ?? 0) * s,
      z: -lateral,
    });
  }
  pulse(delta, slide) {
    this.energy = Math.max(this.energy, Math.min(1, delta / 7));
    this.jolt = Math.max(this.jolt, Math.min(0.21, delta * 0.026));
    this.scrape = Math.max(this.scrape, Math.min(1, slide * 0.12));
  }
  advance(next, dt, wet) {
    const sn = Math.sin(next.heading),
      cs = Math.cos(next.heading);
    next.x -= sn * this.side * dt;
    next.y += cs * this.side * dt;
    const turn = this.spin * dt;
    next.heading += turn;
    // Rotate the velocity into the new body frame, preserving momentum.
    const f = next.v;
    next.v = f * Math.cos(turn) + this.side * Math.sin(turn);
    this.side = (this.side * Math.cos(turn) - f * Math.sin(turn)) * Math.exp(-(4.5 - 2 * wet) * dt);
    this.spin *= Math.exp(-(3.3 - 1.1 * wet) * dt);
    this.jolt *= Math.exp(-11 * dt);
    this.energy *= Math.exp(-12 * dt);
    this.scrape *= Math.exp(-6 * dt);
  }
}

// Follow the displaced position with the collision body as well as the
// render instance. Restore lane tracking gradually once the impulse fades.
export function deflect(car, next, dt, ground) {
  const d = car.deflection;
  if (!d) return;
  const decay = Math.exp(-3.1 * dt),
    back = Math.exp(-1.1 * dt);
  const x = clamp(d.x * back + d.vx * dt, 2.3),
    y = clamp(d.y * back + d.vy * dt, 2.3);
  const yaw = clamp(d.yaw * back + d.omega * dt, 0.92);
  d.vx *= decay;
  d.vy *= decay;
  d.omega *= decay;
  const u = next.x + x,
    v = next.y + y;
  if (ground.roofAt?.(u, v) > 0 || ground.staticContact?.(u, v, next.heading + yaw, car.body)) {
    d.vx = d.vy = d.omega = 0;
    d.x *= back;
    d.y *= back;
    d.yaw *= back;
  } else {
    d.x = x;
    d.y = y;
    d.yaw = yaw;
  }
  next.x += d.x;
  next.y += d.y;
  next.heading += d.yaw;
  if (Math.hypot(d.x, d.y, d.yaw, d.vx, d.vy, d.omega) < 0.002) car.deflection = null;
}
