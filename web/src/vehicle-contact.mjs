// Local east/north metres. The sedan uses the same 1300 kg as rapier-drive.
// Other masses are estimates for the procedural fleet, not survey data.
import { CAR_TYPES } from './carmodels.js';

const masses = { sedan: 1300, hatch: 1050, wagon: 1450, suv: 1700, pickup: 2080, van: 2050, bus: 11500 };
const bus = { L: 11.82, W: 2.56 };

export function vehicleBody(x, y, heading, model = 'sedan', driver = null) {
  const type = model === 'truck' ? 'pickup' : model === 'taxi' ? 'hatch' : model;
  const { L, W } = type === 'bus' ? bus : CAR_TYPES[type];
  // Include bumper overhang, omit mirrors.
  const half = L / 2 + 0.07,
    width = W / 2 + 0.02;
  return {
    x,
    y,
    heading,
    half,
    width,
    radius: Math.hypot(half, width),
    driver,
    mass: type === 'bus' && driver?.model === 'electric' ? 13500 : masses[type],
  };
}
const sedan = vehicleBody(0, 0, 0);

// Keep the whole reachable disc for this frame, including any deflected slide.
export function nearbyVehicles(vehicles, x, y, travel = 0, shape = sedan) {
  return vehicles?.filter((body) => {
    const dx = body.x - x,
      dy = body.y - y;
    return dx * dx + dy * dy <= (travel + body.radius + shape.radius) ** 2;
  });
}

// Separating axis test for two oriented rectangles. The least penetration
// axis gives the contact normal pointing from the player into the other body.
export function vehicleContact(x, y, heading, other, shape = sedan) {
  const dx = other.x - x,
    dy = other.y - y;
  const c = Math.cos(heading),
    s = Math.sin(heading);
  const u = Math.cos(other.heading),
    v = Math.sin(other.heading);
  const cos = Math.abs(c * u + s * v),
    sin = Math.abs(c * v - s * u);
  let depth = Infinity,
    nx,
    ny;
  function axis(ax, ay, reach) {
    const d = dx * ax + dy * ay;
    const overlap = reach - Math.abs(d);
    if (overlap <= 1e-9) return false;
    if (overlap < depth) {
      depth = overlap;
      nx = d < 0 ? -ax : ax;
      ny = d < 0 ? -ay : ay;
    }
    return true;
  }
  if (
    axis(c, s, shape.half + other.half * cos + other.width * sin) &&
    axis(-s, c, shape.width + other.width * cos + other.half * sin) &&
    axis(u, v, other.half + shape.half * cos + shape.width * sin) &&
    axis(-v, u, other.width + shape.width * cos + shape.half * sin)
  ) {
    return { other, nx, ny, shape };
  }
  return null;
}

// Inelastic normal impulse. The road constrains NPCs to forward travel along
// their route. A parked car or a bus at its stop has the handbrake engaged.
// Project the player's new velocity back onto its signed drivetrain speed.
export function impactSpeed({ other, nx, ny, shape }, heading, speed) {
  const npc = other.driver;
  const a = nx * Math.cos(heading) + ny * Math.sin(heading);
  const b = nx * Math.cos(other.heading) + ny * Math.sin(other.heading);
  const closing = speed * a - (npc?.v ?? 0) * b;
  if (closing <= 0) return speed;
  const movable = npc && !(npc.wait > 0);
  const impulse = closing / (1 / shape.mass + (movable ? (b * b) / other.mass : 0));
  if (movable) npc.v = Math.max(0, npc.v + (b * impulse) / other.mass);
  // If the lane constraint absorbed some of the impulse, do not keep
  // driving through an oncoming car that is now stopped.
  const delta = Math.max(impulse / shape.mass, speed * a - (npc?.v ?? 0) * b);
  const result = speed - delta * a;
  return Math.max(-7, Math.min(33, result));
}

// Normal AI braking starts before the hard sweep, including for a player
// stopped across the lane. Use the crosswise projection of the entire car.
export function playerAhead(body, player) {
  const shape = player.vehicleShape ?? sedan;
  const c = Math.cos(body.heading),
    s = Math.sin(body.heading);
  const dx = player.pos.x - body.x,
    dy = player.pos.y - body.y;
  const ahead = c * dx + s * dy;
  if (ahead <= 0) return null;
  const turn = player.heading - body.heading;
  const cos = Math.abs(Math.cos(turn)),
    sin = Math.abs(Math.sin(turn));
  if (Math.abs(c * dy - s * dx) > body.width + shape.width * cos + shape.half * sin + 0.15) return null;
  const gap = ahead - body.half - shape.half * cos - shape.width * sin;
  return { gap, speed: (player.v ?? 0) * Math.cos(turn) };
}

// Traffic moves after the player. Sweep the NPC's actual lane placement,
// including steering, pull-in and edge transitions, against the accepted car.
// At a route respawn only test the destination, never the span across town.
export function trafficContact(body, next, player, respawn) {
  const shape = player.vehicleShape ?? sedan;
  const dx = next.x - body.x,
    dy = next.y - body.y;
  const delta = next.heading - body.heading;
  const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
  const reach = shape.radius + body.radius + (respawn ? 0 : Math.hypot(dx, dy));
  if (Math.abs(next.x - player.pos.x) > reach || Math.abs(next.y - player.pos.y) > reach) return null;
  const steps = respawn
    ? 1
    : Math.max(1, Math.ceil((Math.hypot(dx, dy) + Math.abs(turn) * body.radius) / 0.2));
  const sample = { ...body };
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    sample.x = body.x + t * dx;
    sample.y = body.y + t * dy;
    sample.heading = body.heading + t * turn;
    const hit = vehicleContact(player.pos.x, player.pos.y, player.heading, sample, shape);
    if (hit) return hit;
  }
  return null;
}
