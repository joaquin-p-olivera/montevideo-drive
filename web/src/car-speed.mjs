import { steering } from './vehicle-controls.mjs';

// Gameplay calibration. Speeds are m/s, longitudinal and lateral limits m/s².
// Keep the driving profile independent of the mesh and collision footprint.
const gt = { limit: 150 / 3.6, pull: 5.55, brake: 9.1, grip: 9.6, steerRate: 6.3, yawTime: 0.085 };
const taxi = { limit: 130 / 3.6, pull: 3.85, brake: 8.05, grip: 8.2, steerRate: 5.1, yawTime: 0.13 };
const standard = { ...taxi, limit: 125 / 3.6, pull: 4.3 };

export function carProfile(model) {
  return model === 'gt' ? gt : model === 'taxi' ? taxi : standard;
}

export function nextCarSpeed(speed, dt, throttle, brake, profile = standard, grade = 0) {
  const v = Math.abs(speed);
  const direction = Math.sign(speed);
  // The service brake overrides the accelerator. Opposite input stops before
  // engaging the other direction, even on a long frame.
  if (brake || speed * throttle < 0) {
    const decel = profile.brake * (brake ? 1 : 0.79) + direction * grade * 9.81;
    return direction * Math.max(0, v - dt * Math.max(1, decel)) || 0;
  }
  const drag = 0.18 + 0.00072 * v * v;
  const hill = 9.81 * grade;
  if (!throttle) {
    const coast = direction * Math.max(0, v - dt * (drag + 0.39 + direction * hill));
    return Math.max(-7, Math.min(profile.limit, coast));
  }

  // Gentle take-up at launch, then torque falls as speed rises.
  const launch = 1 - 0.47 * Math.exp(-v / 2.2);
  const pull = throttle > 0 ? (profile.pull * launch) / (1 + (v / 30) ** 2) : -2.9 * launch;
  const next = speed + (pull - Math.sign(throttle) * drag - hill) * dt;
  return Math.max(-7, Math.min(profile.limit, throttle > 0 ? Math.max(0, next) : Math.min(0, next)));
}

// The simulation advances at fixed ticks. Positions are east/north metres,
// the front wheel angle and heading are radians, positive to the left.
export function advanceCar(dt, state, profile = standard, half = 1.3) {
  const { throttle, steerIn, brake, pitch = 0 } = state;
  const grade = Math.max(-0.15, Math.min(0.15, Math.sin(pitch)));
  const v = nextCarSpeed(state.v, dt, throttle, brake, profile, grade);
  const steer = steering(state.steer, steerIn, v, dt, profile.steerRate);
  const speed = Math.abs(v);
  const wheelAngle = (steer * 0.51) / (1 + (speed / 12) ** 2);
  // Bicycle geometry at parking speed. Braking consumes some of the same
  // tyre grip as cornering, and yaw takes time to build and unwind.
  const decel = dt > 0 ? Math.max(0, (Math.abs(state.v) - speed) / dt) : 0;
  const grip = profile.grip * Math.sqrt(1 - Math.min(0.85, (decel / profile.grip) ** 2));
  const curvature = Math.tan(wheelAngle) / (2 * half);
  const target = (v * curvature) / Math.hypot(1, (speed * speed * curvature) / grip);
  const previous = state.yawRate ?? 0;
  const yawRate = speed ? previous + (target - previous) * (1 - Math.exp(-dt / profile.yawTime)) : 0;
  const yaw = Math.max(-0.23 * speed, Math.min(0.23 * speed, yawRate));
  const heading = state.heading + yaw * dt;
  const mid = (state.heading + heading) / 2;
  // Move the midpoint about the rear axle, fading out the offset at speed.
  const lateral = (half * yaw) / (1 + (speed / 9) ** 2);
  const x = state.x + dt * (v * Math.cos(mid) - lateral * Math.sin(mid));
  const y = state.y + dt * (v * Math.sin(mid) + lateral * Math.cos(mid));
  return { x, y, heading, v, steer, wheelAngle, yawRate };
}
