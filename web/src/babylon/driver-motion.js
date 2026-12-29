// Read the solved vehicle, including coasting, reverse and collision losses.
// Positive steer = left. A left turn loads the occupant toward cabin +Z.
const limit = (value, max) => Math.max(-max, Math.min(max, value));
const follow = (value, target, rate, dt) => value + (target - value) * -Math.expm1(-rate * dt);

export function driverMotion(wheel = 0) {
  let speed = 0,
    heading,
    previous = 0,
    glance = 0,
    pulse = 0;
  const pose = { time: 0, wheel, look: 0, eyes: 0, lean: 0, sway: 0, brace: 0 };
  function advance(dt, car, signal) {
    if (dt <= 0) return pose;
    // Like the suspension, follow the direction of travel in a slide.
    const course = car.heading - (car.slide ?? 0);
    const turn = course - (heading ?? course);
    const lateral = (car.speed * Math.atan2(Math.sin(turn), Math.cos(turn))) / dt;
    const loss = speed - car.speed;
    heading = course;
    speed = car.speed;
    pose.time += dt;
    // Limit to the arc attainable without releasing either hand.
    pose.wheel = limit(2.15 * car.wheelAngle, 1.02);
    if (signal !== previous) glance = Math.abs(signal) === 1 ? 0.46 : 0;
    previous = signal;
    const mirror = glance > 0 ? signal : 0;
    glance -= dt;
    const curve = pose.wheel * Math.min(1, Math.abs(speed) / 3);
    pose.eyes = follow(pose.eyes, 0.18 * mirror + 0.085 * curve, 18, dt);
    pose.look = follow(pose.look, 0.39 * mirror + 0.32 * curve, 7, dt);
    // A real speed impulse decays independently of the one-tick contact flag.
    if (car.collided && Math.abs(loss) > 1.5) pulse = limit(loss / 8, 1);
    const lean = limit((loss / dt) * 0.011, 0.115) + 0.2 * pulse;
    pose.lean = follow(pose.lean, limit(lean, 0.235), pulse ? 14 : 8, dt);
    pose.sway = follow(pose.sway, limit(lateral * 0.013, 0.11), 7, dt);
    const brake = car.braking ? Math.max(0, (loss * Math.sign(speed)) / dt - 4) : 0;
    pose.brace = follow(pose.brace, Math.min(1, Math.abs(pulse) + brake * 0.085), 12, dt);
    pulse *= Math.exp(-7 * dt);
    if (Math.abs(pulse) < 0.001) pulse = 0;
    return pose;
  }
  return { pose, advance };
}
