import { impactSpeed, nearbyVehicles, vehicleContact } from './vehicle-contact.mjs';

// Local east/north metres. Keep the same footprint for spawning and driving.
// Ground.roofAt uses a 2 m raster. Include the sides and rear for turns and reverse.
const footprint = [
  [2.2, 0],
  [-2.1, 0],
  [0, 0],
];
for (const side of [-0.8, 0.8]) {
  for (const along of [-2.1, -1.05, 0, 1.05, 2.1]) footprint.push([along, side]);
}

function solid(ground, x, y) {
  return Math.abs(x) > 1350 || Math.abs(y) > 1350 || ground.roofAt(x, y) > 0 || ground.heightAt(x, y) < -0.2;
}

function contact(ground, x, y, heading, vehicles, shape) {
  if (vehicles) {
    for (const body of vehicles) {
      const hit = vehicleContact(x, y, heading, body, shape);
      if (hit) return hit;
    }
  }
  const fixed = ground.staticContact?.(x, y, heading, shape);
  if (fixed) return fixed;
  const c = Math.cos(heading),
    s = Math.sin(heading);
  for (const [along, side] of footprint) {
    const px = x + c * along - s * side,
      py = y + s * along + c * side;
    if (solid(ground, px, py)) return { x: px, y: py };
  }
  return null;
}

export function carBlocked(ground, x, y, heading, vehicles, shape) {
  return contact(ground, x, y, heading, nearbyVehicles(vehicles, x, y, 0, shape), shape) !== null;
}

// Bound travel of even the outer corner to 20 cm per sample.
// Refine the first blocked interval to < 1 mm. Never accept its blocked end.
function sweep(ground, x, y, heading, dx, dy, turn, vehicles, shape) {
  const steps = Math.ceil((Math.hypot(dx, dy) + Math.max(2.5, shape?.radius ?? 0) * Math.abs(turn)) / 0.2);
  const at = (t) => contact(ground, x + dx * t, y + dy * t, heading + turn * t, vehicles, shape);
  for (let i = 1; i <= steps; i++) {
    let hi = i / steps,
      hit = at(hi);
    if (!hit) continue;
    let lo = (i - 1) / steps;
    for (let j = 0; j < 8; j++) {
      const mid = (lo + hi) / 2,
        sample = at(mid);
      if (sample) {
        hi = mid;
        hit = sample;
      } else lo = mid;
    }
    return { t: lo, hit };
  }
  return { t: 1, hit: null };
}

// Estimate the local inward normal from occupancy around the first contact.
// The symmetric stencil also handles diagonal shorelines and outside corners.
function tangent(ground, hit, dx, dy) {
  if (hit.nx !== undefined) {
    const into = Math.max(0, dx * hit.nx + dy * hit.ny);
    return [dx - into * hit.nx, dy - into * hit.ny];
  }
  let nx = 0,
    ny = 0;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      if (solid(ground, hit.x + i * 0.05, hit.y + j * 0.05)) {
        nx += i;
        ny += j;
      }
    }
  }
  const norm2 = nx * nx + ny * ny;
  if (!norm2) return [0, 0];
  const into = Math.max(0, dx * nx + dy * ny) / norm2;
  return [dx - into * nx, dy - into * ny];
}

// Accept a proposed pose from either integrator. Keep signed speed, discard
// inward motion and stop at a second obstruction instead of ricocheting.
export function resolveCarMove(ground, pos, heading, nx, ny, newHeading, speed, vehicles, shape, response) {
  const dx = nx - pos.x,
    dy = ny - pos.y;
  const turn = Math.atan2(Math.sin(newHeading - heading), Math.cos(newHeading - heading));
  const length = Math.hypot(dx, dy);
  const nearby = nearbyVehicles(vehicles, pos.x, pos.y, length, shape);
  const { t, hit } = sweep(ground, pos.x, pos.y, heading, dx, dy, turn, nearby, shape);
  if (!hit) return { x: nx, y: ny, heading: newHeading, speed, distance: length, collided: false };

  const x = pos.x + dx * t,
    y = pos.y + dy * t,
    angle = heading + turn * t;
  const [tx, ty] = tangent(ground, hit, dx, dy);
  const slide = sweep(ground, x, y, angle, tx * (1 - t), ty * (1 - t), 0, nearby, shape);
  const fraction = (1 - t) * slide.t;
  const along = Math.hypot(tx, ty);
  const strike = (collision, v) =>
    response ? response.strike(collision, x, y, angle, v) : impactSpeed(collision, angle, v);
  const after = hit.other
    ? strike(hit, speed)
    : !length || along < 1e-9
      ? 0
      : speed * Math.min(1, along / length);
  if (!hit.other) response?.wall?.(hit, x, y, angle, speed, after);
  if (slide.hit?.other) strike(slide.hit, after);
  return {
    x: x + tx * fraction,
    y: y + ty * fraction,
    heading: angle,
    speed: slide.hit ? 0 : after,
    distance: length * t + along * fraction,
    ...(response ? { vehicle: !!hit.other } : {}),
    collided: true,
  };
}
