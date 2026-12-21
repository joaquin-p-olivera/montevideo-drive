// Coordinates in metres, Z up. The avatar's capsule has a 0.31 m radius.
// Start just outside the vehicle so canStand can include the player's car.
const DOOR_CLEARANCE = 0.38;
const EXIT_DISTANCE = 0.8;
const REACH = 1.25;
export const MAX_SPEED = 0.25; // m/s, tolerate rolling to a stop

function door(car, side, distance) {
  const c = Math.cos(car.heading),
    s = Math.sin(car.heading);
  const along = car.vehicleShape.half * (car.vehicle === 'van' ? 0.35 : 0.13);
  const across = side * (car.vehicleShape.width + distance);
  return { x: car.pos.x + along * c - across * s, y: car.pos.y + along * s + across * c };
}

// Test the entire passage from the sill, not only the destination. A curb
// is fine; a barrier, steep drop or another vehicle between them is not.
function passage(car, physics, side, destination) {
  const from = door(car, side, DOOR_CLEARANCE);
  const dx = destination.x - from.x,
    dy = destination.y - from.y;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.1));
  const base = physics.floorAt(car.pos.x, car.pos.y);
  if (!Number.isFinite(base)) return null;
  let z;
  for (let i = 0; i <= steps; i++) {
    const x = from.x + (dx * i) / steps,
      y = from.y + (dy * i) / steps;
    if (!physics.canStand(x, y)) return null;
    z = physics.floorAt(x, y);
    if (!Number.isFinite(z) || Math.abs(z - base) > 0.35) return null;
  }
  return { x: destination.x, y: destination.y, z };
}

export function findExit(car, physics) {
  if (!Number.isFinite(car.v) || Math.abs(car.v) > MAX_SPEED) return null;
  for (const side of [1, -1]) {
    // driver first, then front passenger
    const exit = passage(car, physics, side, door(car, side, EXIT_DISTANCE));
    if (exit) return exit;
  }
  return null;
}

export function canEnter(car, walker, physics) {
  if (!walker.grounded || !Number.isFinite(car.v) || Math.abs(car.v) > MAX_SPEED) return false;
  const { x, y, z } = walker.pos;
  const lateral = (y - car.pos.y) * Math.cos(car.heading) - (x - car.pos.x) * Math.sin(car.heading);
  if (Math.abs(lateral) < car.vehicleShape.width) return false;
  const side = Math.sign(lateral);
  const sill = door(car, side, 0);
  if (Math.hypot(x - sill.x, y - sill.y) > REACH) return false;
  const path = passage(car, physics, side, walker.pos);
  return path !== null && Math.abs(z - path.z) <= 0.1;
}
