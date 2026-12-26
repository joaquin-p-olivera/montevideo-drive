export const hz = 60;
export const duration = 13;
const rad = Math.PI / 180;
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const ramp = (t, start, length) => ease((t - start) / length);
export function motion(t, sign) {
  const blend = ramp(t, 0.65, 0.72) * (1 - ramp(t, 11.3, 0.84));
  const speed = blend * (1 + 0.32 * ramp(t, 3, 0.85) + 0.33 * ramp(t, 6, 0.88) - 0.65 * ramp(t, 8, 0.95));
  const yaw = sign * rad * (45 * ramp(t, 2, 1.05) - 90 * ramp(t, 4.2, 1.65) + 180 * ramp(t, 8.4, 2.65));
  return { speed, blend, yaw };
}
// Integrate route and scalar odometer separately. Phase follows arc length.
export function route(sign) {
  let x = 0,
    z = 0,
    travel = 0;
  return Array.from({ length: duration * hz + 1 }, (_, i) => {
    const seconds = i / hz;
    if (i) {
      const { speed, yaw } = motion(seconds - 0.5 / hz, sign);
      const ds = speed / hz;
      travel += ds;
      x += ds * Math.cos(yaw);
      z -= ds * Math.sin(yaw);
    }
    return {
      seconds,
      x,
      z,
      travel,
      ...motion(seconds, sign),
      anticipation: motion(seconds + 0.44, sign).yaw - motion(seconds, sign).yaw,
    };
  });
}
export function group(t, id) {
  const w = 0.78,
    a = t * w + id * 2.3;
  const travel = t * 1.28 + 0.11 * Math.sin(a) + 0.38 * Math.sin(t * 0.32 + id * 1.1);
  const lane = id % 3;
  const z = (lane - 1) * 1.12;
  return {
    seconds: t + id * 1.37,
    x: travel + (id - 2.5) * 1.08 + z * 0.36,
    z,
    travel: travel + 2 + id * 0.43,
    blend: 1,
    speed: 1.28 + 0.11 * w * Math.cos(a) + 0.38 * 0.32 * Math.cos(t * 0.32 + id * 1.1),
    yaw: 0,
    anticipation: 0,
  };
}

// Stress input for GE. A hard stop with a short blend, followed by a
// half turn parallel to the curb and a return on the same line.
export function pauseRoute(length, side) {
  const speed = 1.2;
  const heading = (t) => Math.PI * ramp(t, 1.4, 1.2);
  return Array.from({ length: 4 * hz + 1 }, (_, i) => {
    const seconds = i / hz;
    const x = speed * (Math.min(seconds, 1) - Math.max(seconds - 3, 0));
    const travel = speed * (Math.min(seconds, 1) + Math.max(seconds - 3, 0));
    const blend = 1 - ramp(seconds, 1, 1 / 6) + ramp(seconds, 3, 1 / 6);
    return {
      seconds,
      x,
      z: 0,
      travel,
      phase: 2 * Math.PI * (side * 0.5 + 1 - speed / length),
      blend,
      speed: seconds >= 1 && seconds < 3 ? 0 : speed,
      yaw: heading(seconds),
      anticipation: heading(seconds + 0.4) - heading(seconds),
    };
  });
}
