// Local east/north/up metres. Sweep the boom from the car every frame, even
// while rotating or recovering from an obstruction. A free endpoint alone
// doesn't rule out a building between the car and the camera.
function safeDistance(ground, x, y, z, c, s, distance, height) {
  const steps = Math.ceil(distance / 0.25);
  for (let i = 1; i <= steps; i++) {
    const d = (distance * i) / steps;
    const px = x - c * d,
      py = y - s * d;
    const ray = z + 1.2 + ((height - 1.2) * d) / distance;
    // Leave room for the near plane alongside a wall and at corners.
    if (
      ground.roofAt(px, py) > ray - 0.4 ||
      ground.roofAt(px - 0.4 * s, py + 0.4 * c) > ray - 0.4 ||
      ground.roofAt(px + 0.4 * s, py - 0.4 * c) > ray - 0.4 ||
      ground.heightAt(px, py) > ray - 0.5
    ) {
      return Math.max(0, d - 0.6);
    }
  }
  return distance;
}

// Omit the previous state on spawn or teleport. Smooth the boom relative
// to the car, so the chase distance doesn't grow with frame latency.
export function drivingCamera({ pos: { x, y }, z, heading, v, steer, ground, load }, dt, state) {
  const speed = Math.min(1, Math.abs(v) / 33);
  state ??= {
    yaw: heading,
    pace: speed,
    turn: 0,
    sway: 0,
    drift: 0,
    boom: 0,
    surge: 0,
    distance: 8.5 + 2.5 * speed,
    reverseTime: 0,
    reverse: false,
    orbit: 0,
    eyeZ: z + 3.2 + speed * 0.6,
  };
  const follow = 1 - Math.exp(-8 * dt);
  state.pace += (speed - state.pace) * (1 - Math.exp(-4 * dt));
  state.yaw += (heading - state.yaw) * follow;
  state.turn += (steer * Math.max(-1, Math.min(1, v / 8)) - state.turn) * follow;

  // Hold the view at a stop. Ignore momentary rebounds and orbit around
  // the car instead of interpolating straight through its body.
  state.reverseTime = v < -0.5 ? state.reverseTime + dt : 0;
  if (state.reverseTime >= 0.3) state.reverse = true;
  if (v > 0.5) state.reverse = false;
  state.orbit = Math.max(0, Math.min(1, state.orbit + (state.reverse ? dt : -dt)));
  const angle = Math.PI * state.orbit ** 2 * (3 - 2 * state.orbit);
  // A second-order camera mount trails a change of direction and
  // settles after a stop. Apply offsets before the collision sweep.
  if (load && dt > 0) {
    const steps = Math.ceil(dt * 60),
      h = dt / steps;
    for (let i = 0; i < steps; i++) {
      state.drift += h * (54 * (load.side * 0.36 - state.sway) - 10 * state.drift);
      state.sway += h * state.drift;
      state.surge += h * (68 * (-3.7 * load.fore - state.boom) - 11 * state.surge);
      state.boom += h * state.surge;
    }
  }
  const yaw = state.yaw + angle - state.sway,
    c = Math.cos(yaw),
    s = Math.sin(yaw);
  const dive = load?.fore ?? 0;
  const height = 3.2 + state.pace * 0.6 + 0.86 * dive;
  const desired = 8.5 + 2.5 * state.pace - 1.6 * dive + state.boom;
  const reach = state.distance + (desired - state.distance) * (1 - Math.exp(-5 * dt));
  state.eyeZ += (z + height - state.eyeZ) * follow;
  state.eyeZ = Math.max(z + 2.5, state.eyeZ);
  state.distance = safeDistance(ground, x, y, z, c, s, reach, state.eyeZ - z);
  state.eyeX = x - c * state.distance;
  state.eyeY = y - s * state.distance;
  state.eyeZ = Math.max(state.eyeZ, Math.max(0, ground.heightAt(state.eyeX, state.eyeY)) + 1.2);

  // Aim into the bend. As the boom retracts, keep the car in frame.
  const aim = heading + angle + 0.24 * state.turn - state.sway * 0.45 + 0.12 * (load?.side ?? 0);
  const lead = Math.min(3 + 2 * state.pace, state.distance * 0.5);
  state.aimX = x + Math.cos(aim) * lead;
  state.aimY = y + Math.sin(aim) * lead;
  state.aimZ = z + 1.2;
  return state;
}
