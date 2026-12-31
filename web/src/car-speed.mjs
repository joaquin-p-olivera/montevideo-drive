import { steering } from './vehicle-controls.mjs';

// Gameplay calibration. Speeds are m/s, longitudinal and lateral limits m/s².
// Keep the driving profile independent of the mesh and collision footprint.
const gt = {
  limit: 150 / 3.6,
  pull: 5.55,
  brake: 10,
  grip: 9.6,
  steerRate: 6.3,
  yawTime: 0.085,
  rearDrive: true,
  breakaway: 1.28,
};
const taxi = {
  limit: 130 / 3.6,
  pull: 3.85,
  brake: 8.85,
  grip: 8.2,
  steerRate: 5.1,
  yawTime: 0.13,
  rearDrive: false,
  breakaway: 0.91,
};
const standard = { ...taxi, breakaway: 0, limit: 125 / 3.6, pull: 4.3 };

export function carProfile(model) {
  return model === 'gt' ? gt : model === 'taxi' ? taxi : standard;
}

export function nextCarSpeed(speed, dt, throttle, brake, profile = standard, grade = 0, traction = 1, motor) {
  const v = Math.abs(speed);
  const direction = Math.sign(speed);
  // The service brake overrides the accelerator. Opposite input stops before
  // engaging the other direction, even on a long frame.
  if (brake || speed * throttle < 0) {
    const decel = profile.brake * traction * (brake ? 1 : 0.83) + direction * grade * 9.81;
    const remaining = v - dt * Math.max(1, decel);
    // Settle sub-centimetre motion under held brakes at the end of a stop.
    return dt > 0 && remaining < 0.025 ? 0 : direction * Math.max(0, remaining) || 0;
  }
  const drag = 0.18 + 0.00072 * v * v;
  const hill = 9.81 * grade;
  if (!throttle) {
    const coast = direction * Math.max(0, v - dt * (drag + (motor?.coast ?? 0.39) + direction * hill));
    return Math.max(-7, Math.min(profile.limit, coast));
  }

  // Gentle take-up at launch, then torque falls as speed rises.
  const launch = 1 - 0.47 * Math.exp(-v / 2.2);
  const pull = throttle > 0 ? (profile.pull * launch) / (1 + (v / 30) ** 2) : -2.9 * launch;
  const thrust = motor && throttle > 0 ? motor.thrust : Math.min(1, traction * 1.18) * pull;
  const next = speed + (thrust - Math.sign(throttle) * drag - hill) * dt;
  return Math.max(-7, Math.min(profile.limit, throttle > 0 ? Math.max(0, next) : Math.min(0, next)));
}

// The simulation advances at fixed ticks. Positions are east/north metres,
// the front wheel angle and heading are radians, positive to the left.
export function advanceCar(dt, state, profile = standard, half = 1.3) {
  const { throttle, steerIn, brake, pitch = 0 } = state;
  const grade = Math.max(-0.15, Math.min(0.15, Math.sin(pitch)));
  // X progressively locks only the rear axle. Space keeps priority and
  // opposite throttle must still stop the vehicle before engaging reverse.
  const wet = profile.breakaway ? Math.max(0, Math.min(1, state.wet ?? 0)) : 0;
  const { load, damage } = state;
  const traction = (1 - 0.34 * wet) * (1 - 0.29 * (damage?.drag ?? 0));
  const support = (state.contacts ?? 4) / 4;
  const capacity = (load?.capacity ?? 1) * Math.max(0.05, support);
  if (!support) {
    const course = state.heading - (state.slide ?? 0);
    const v = state.v * Math.exp(-dt * 0.009);
    return {
      x: state.x + dt * v * Math.cos(course),
      y: state.y + dt * v * Math.sin(course),
      v,
      heading: state.heading,
      steer: state.steer,
      wheelAngle: 0,
      yawRate: 0,
      pressure: 0,
      slide: state.slide ?? 0,
    };
  }
  const frontUp = support < 1 && load?.front === 0;
  const rearUp = support < 1 && load?.front === 1;
  const pulling = profile.breakaway > 0 && state.handbrake === true && !brake && state.v * throttle >= 0;
  const pressure = state.pressure ?? 0;
  const nextPressure = pressure + (Number(pulling) - pressure) * (1 - Math.exp(-dt * (pulling ? 12 : 8)));
  const lock = rearUp ? 0 : nextPressure;
  // Reverse bypasses the automatic gearbox. Gate both directions when
  // the driven axle lifts, but keep opposite input available for braking.
  const lifted = profile.rearDrive ? rearUp : frontUp;
  const force = pulling || (lifted && state.v * throttle >= 0) ? 0 : throttle;
  const motor = state.automatic?.step(dt, state.v, force, brake, traction * capacity, load);
  if (motor && damage) motor.thrust *= 1 - 0.71 * Math.max(0, (damage.engine - 0.55) / 0.45);
  // With a wheel off the road, service braking must respect the same
  // support limit as Space. Keep the four-wheel pedal calibration.
  const braking = brake || (support < 1 && force * state.v < 0);
  let v = nextCarSpeed(
    state.v,
    dt,
    force,
    brake,
    profile,
    grade,
    traction * (braking ? capacity : 1 - 0.22 * (1 - capacity)),
    motor
  );
  const slide = state.slide ?? 0;
  const scrub = Math.abs(Math.sin(slide)) * 4.2;
  const drag =
    scrub +
    (damage?.drag ?? 0) * 1.26 * Math.min(1, Math.abs(state.v) / 4) +
    (brake ? 0 : lock * 4.8 * traction);
  v = Math.sign(v) * Math.max(0, Math.abs(v) - drag * dt) || 0;
  const reversing = state.automatic && state.steer * steerIn < 0;
  const steer = steering(state.steer, steerIn, v, dt, profile.steerRate * (reversing ? 0.81 : 1));
  const speed = Math.abs(v);
  const wheelAngle = (steer * 0.51 + (damage?.pull ?? 0)) / (1 + (speed / 12) ** 2);
  // Bicycle geometry at parking speed. Braking consumes some of the same
  // tyre grip as cornering, and yaw takes time to build and unwind.
  const decel = dt > 0 ? Math.max(0, (Math.abs(state.v) - speed) / dt) : 0;
  const roadGrip = profile.grip * traction * capacity * (1 - 0.12 * (state.automatic?.spin ?? 0));
  const grip = roadGrip * Math.sqrt(1 - Math.min(0.85, (decel / roadGrip) ** 2));
  const curvature = frontUp ? 0 : Math.tan(wheelAngle) / (2 * half);
  const target = (v * curvature) / Math.hypot(1, (speed * speed * curvature) / grip);
  // Slip is the angle between the nose and the velocity, positive when
  // the rear steps out to the right. Saturated tyres break away sooner on
  // wet pavement. Power unloads the driven axle's cornering capacity.
  const pace = Math.max(0, Math.min(1, (v - 2) / 8));
  const demand = (speed * speed * Math.abs(curvature)) / grip;
  const excess = Math.max(0, Math.min(1, (demand - 1.45) / 1.5));
  const power = force > 0 && !brake ? 1 : 0;
  // A light rear axle is more likely to step out during trail braking.
  const unloading = Math.max(0, load?.fore ?? 0);
  const rear =
    profile.breakaway *
    pace *
    (1 + 1.4 * unloading) *
    (lock + excess * (0.08 + 0.24 * wet + (profile.rearDrive ? power * 0.38 : 0)));
  const front =
    !profile.breakaway || profile.rearDrive
      ? 0
      : power * excess * (0.09 + wet * 0.15 + Math.max(0, -(load?.fore ?? 0)));
  const restoring = !frontUp && Math.sign(slide) * steer < 0;
  const spin = frontUp || rearUp ? 0 : steer * rear * (1.12 + 0.32 * wet);
  const previous = state.yawRate ?? 0;
  // Weight still on the inside of the new turn delays a direction change.
  const reversal = frontUp ? 0 : Math.max(0, -steer * (load?.side ?? 0));
  // A saturated outside front tyre widens the line. Reversing the
  // steering first unloads the old outside wheel, especially on the taxi.
  const balance = (load?.frontLoss ?? 0) - (load?.rearLoss ?? 0);
  const push = Math.max(0, balance) * (profile.rearDrive ? 0.16 : 0.36);
  const inertia =
    profile.yawTime * (1 + (profile.rearDrive ? 4 : 6) * reversal + 0.23 * (load?.frontLoss ?? 0));
  const yawRate = speed
    ? previous + (target * (1 - front) * (1 - push) + spin - previous) * (1 - Math.exp(-dt / inertia))
    : 0;
  const yaw = Math.max(-0.23 * speed, Math.min(0.23 * speed, yawRate));

  // Only part of the rotation can be followed by the contact patches.
  // A countersteer shortens recovery without snapping the travel direction.
  // The saloon takes longer to catch a large slide. Once the tyres
  // point along the road again, grip should quickly cancel residual slip.
  const align = load && !profile.rearDrive ? 1.34 - 0.5 * Math.min(1, Math.abs(slide) / 0.09) : 1;
  const recovery = (restoring ? 4.6 : 2.65) * align * traction * (1 - 0.85 * lock);
  const release = slide * (1 - Math.exp(-recovery * dt));
  const free = slide + (yaw - target * (1 - front) * (1 - push)) * Math.min(1, rear) * dt - release;
  const maxSlip = pace * 0.96;
  const nextSlide = Math.max(-maxSlip, Math.min(maxSlip, free));
  // Rear grip returning pulls the nose back toward the existing path.
  // Reserve only the available lateral impulse to bend the path itself.
  const pathCorrection = Math.min(Math.abs(release), (grip * 0.32 * dt) / Math.max(1, speed));
  let turn = yaw * dt - release + Math.sign(release) * pathCorrection;
  // Spinning the driven axle must not give the car extra cornering force.
  // Constrain the course (heading minus slip), not the rotation of the nose.
  if (power && excess && profile.breakaway && speed > 0) {
    const available = (grip * dt) / speed;
    const course = turn - (nextSlide - slide);
    turn += Math.min(available, Math.max(-available, course)) - course;
  }
  const heading = state.heading + turn;
  const mid = (state.heading + heading - slide - nextSlide) / 2;
  // Move the midpoint about the rear axle, fading out the offset at speed.
  const lateral = (half * yaw) / (1 + (speed / 9) ** 2);
  const x = state.x + dt * (v * Math.cos(mid) - lateral * Math.sin(mid));
  const y = state.y + dt * (v * Math.sin(mid) + lateral * Math.cos(mid));
  return { x, y, heading, v, steer, wheelAngle, yawRate, slide: nextSlide, pressure: nextPressure };
}
