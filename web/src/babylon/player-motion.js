import { Vector3 } from '@babylonjs/core';

const clamp = (v, limit = 1) => Math.min(limit, Math.max(-limit, v));
const unit = (v) => Math.max(0, clamp(v));
const angle = (v) => Math.atan2(Math.sin(v), Math.cos(v));
const follow = (v, target, rate, dt) => v + (target - v) * (1 - Math.exp(-rate * dt));

// The controller already turns towards the requested direction. Follow that
// turn once, with a bounded angular speed and one weight transfer per quarter
// turn. Never feed visual offsets back into the capsule or the camera.
export function playerMotion() {
  const pose = { heading: 0, bank: 0, lean: 0, lower: 0, shift: 0, step: 0, look: 0 };
  const motion = { playerPose: pose, phase: 0, walkSpeed: 0, travel: 0, run: 0, flight: 0 };
  let speed, yaw, pivot, turn, drive, rest, airborne, descent, impact, age, time;
  return function update(walker, dt, distance) {
    const { grounded, heading, verticalSpeed = 0 } = walker;
    if (!dt || dt > 0.32 || distance > 0.95) {
      speed = walker.speed;
      yaw = heading;
      motion.travel = pivot = turn = drive = rest = descent = impact = age = time = 0;
      airborne = !grounded;
      dt = 0;
    }
    time += dt;
    const delta = angle(heading - yaw);
    const rotation = clamp(delta * (1 - Math.exp(-24 * dt)), 8.4 * dt);
    yaw += rotation;
    const spin = dt ? rotation / dt : 0;
    turn = follow(turn, clamp(spin / 6), 17, dt);
    if (Math.abs(turn) < 0.025) pivot = 0;
    else pivot += Math.abs(rotation);
    const acceleration = dt ? (walker.speed - speed) / dt : 0;
    drive = follow(drive, clamp(acceleration / 13), 12, dt);
    speed = walker.speed;
    rest = follow(rest, grounded && speed < 0.05 ? 1 : 0, speed ? 12 : 2, dt);
    motion.walkSpeed = speed;
    // Blend through a jog at intermediate speed. Phase stays distance-driven.
    motion.run = unit((speed - 1.65) / 2.85);
    if (!grounded) {
      descent = Math.max(descent, -verticalSpeed);
      impact = 0;
    } else if (airborne) {
      age = 0;
      impact = unit((descent - 1) / 3);
      descent = 0;
    } else if (dt) motion.travel += distance;
    airborne = !grounded;
    age += dt;
    // Peak knee compression 85 ms after contact, then a slower recovery.
    const u = age / 0.085;
    const land = impact * u * Math.exp(1 - u);
    const clearance = grounded
      ? 0
      : walker.pos.z - (walker.floorZ ?? walker.physics.floorAt(walker.pos.x, walker.pos.y));
    motion.flight = 0.94 * unit(clearance / 0.42);
    // Follow the suspension arc of the source run instead of holding a key.
    motion.flightPhase = (5 - 2.4 * clamp(verticalSpeed / 4.1)) / 23;
    pose.heading = yaw;
    pose.bank = turn * (0.065 + 0.075 * unit(speed / 4));
    pose.lean = drive * 0.12 + land * 0.18 + 0.07 * motion.flight;
    pose.lower = 0.079 * land + Math.max(0, -drive) * 0.033;
    pose.step = grounded ? Math.sin(2 * pivot) * turn : 0;
    pose.shift = 0.025 * pose.step + rest * 0.019 * Math.sin(1.08 * time);
    pose.look = clamp(delta, 0.75) + rest * 0.29 * Math.sin(0.83 * time) * Math.sin(1.51 * time);
    return motion;
  };
}

// F08 has no hair joints. Weight only the free ends in the original bind
// space and keep the scalp, skeleton and shared atlas unchanged.
export function secondaryMotion(actor) {
  const hair = actor.assets.meshes.find((m) => m.skeleton && m.material?.name === 'hair');
  const pack = actor.entry.wear.includes('pack') ? actor.accessories[0] : null;
  const origin = pack?.position.clone();
  const up =
    pack && Vector3.TransformNormal(Vector3.Up(), pack.parent.computeWorldMatrix(true).clone().invert());
  let bind, vertices, weights;
  if (hair) {
    bind = hair.getVerticesData('position', true, true);
    vertices = Float32Array.from(bind);
    weights = new Float32Array(bind.length / 3);
    for (let i = 0; i < weights.length; i++) weights[i] = unit((1.55 - bind[i * 3 + 1]) / 0.26) ** 2;
    hair.setVerticesData('position', vertices, true);
  }
  let sway = 0,
    drag = 0,
    bounce = 0,
    lastX = 0,
    lastZ = 0;
  return (dt, motion) => {
    const { bank, lean, lower } = motion.playerPose;
    if (!dt) sway = drag = bounce = 0;
    const beat = Math.sin((2 * Math.PI * motion.travel) / 1.45);
    const pace = unit(motion.walkSpeed / 3);
    sway = follow(sway, -0.2 * bank + 0.009 * beat * pace, 13, dt);
    drag = follow(drag, -0.06 * lean - 0.012 * pace - 0.018 * motion.flight, 11, dt);
    bounce = follow(bounce, 0.009 * beat * pace + 0.19 * lower - 0.009 * motion.flight, 18, dt);
    if (pack) origin.addToRef(up.scale(bounce), pack.position);
    if (!hair || (dt && Math.abs(sway - lastX) + Math.abs(drag - lastZ) < 0.00025)) return;
    for (let i = 0; i < weights.length; i++) {
      vertices[i * 3] = bind[i * 3] + sway * weights[i];
      vertices[i * 3 + 2] = bind[i * 3 + 2] + drag * weights[i];
    }
    hair.updateVerticesData('position', vertices);
    lastX = sway;
    lastZ = drag;
  };
}
