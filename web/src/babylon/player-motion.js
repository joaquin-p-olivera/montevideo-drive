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
  let stopAge, stopSpeed, pulse, brace, brush, tilt, pitch, focus;
  return function update(walker, dt, distance, cue) {
    const { grounded, heading, verticalSpeed = 0 } = walker;
    if (speed === undefined || !dt || dt > 0.32 || distance > 0.95) {
      speed = walker.speed;
      yaw = heading;
      motion.travel = pivot = turn = drive = rest = descent = impact = age = time = 0;
      airborne = !grounded;
      stopAge = 1;
      stopSpeed = pulse = brace = brush = tilt = pitch = focus = 0;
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
    // A single catch step transfers weight after braking, even if the
    // capsule has already stopped. Never advance the distance clock for it.
    if (grounded && !airborne && acceleration < -5 && speed > 0.7 && stopAge > 0.42) {
      stopAge = 0;
      stopSpeed = unit(speed / 4.5);
    }
    stopAge += dt;
    if (!grounded || (stopAge > 0.4 && walker.speed > 0.6)) stopSpeed = 0;
    const catchStep = unit((stopAge - 0.045) / 0.32);
    pose.brake = catchStep < 1 ? Math.sin(Math.PI * catchStep) ** 2 * stopSpeed : 0;
    pose.plant = stopSpeed * catchStep * catchStep * (3 - 2 * catchStep) * unit(1 - walker.speed / 1.65);
    // Suppress repeated jolts while the player holds a key against a wall.
    const hit = unit(((walker.blockedSpeed ?? 0) - 0.6) / 3.5);
    pulse = Math.max(hit, pulse * Math.exp(-6 * dt));
    brace = follow(brace, grounded ? Math.max(pulse, cue?.contact ?? 0) : 0, 17, dt);
    brush = follow(brush, grounded ? (cue?.brush ?? 0) : 0, 10, dt);
    pose.brace = brace;
    pose.brush = brush;
    drive = follow(drive, clamp(acceleration / 13), 12, dt);
    // The shoulders follow the change of velocity, including a sprint
    // around a corner. A standing pivot shifts weight without banking hard.
    tilt = follow(tilt, turn * (0.035 + 0.2 * unit(walker.speed / 4.8)), 13, dt);
    pitch = follow(pitch, drive * (drive > 0 ? 0.23 : 0.16), 16, dt);
    focus = follow(focus, (cue?.look ?? 0) * (1 - Math.abs(turn)) * (1 - brace), 9, dt);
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
    pose.bank = -tilt + 0.1 * brush;
    pose.lean =
      pitch +
      0.15 * motion.run * (1 - Math.abs(drive)) +
      land * 0.18 +
      0.07 * motion.flight -
      0.17 * brace +
      0.065 * pose.brake;
    pose.lower = Math.min(
      0.105,
      0.079 * land + Math.max(0, -drive) * 0.041 + pose.brake * 0.037 + 0.055 * brace + Math.abs(tilt) * 0.12
    );
    pose.step = grounded ? Math.sin(2 * pivot) * turn : 0;
    pose.shift = 0.036 * pose.step - 0.11 * tilt + 0.036 * brush + rest * 0.019 * Math.sin(1.08 * time);
    pose.look = clamp(delta + focus, 0.85) + rest * 0.14 * Math.sin(0.83 * time) * Math.sin(1.51 * time);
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
