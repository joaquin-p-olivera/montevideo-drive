import { contactDelta, route } from '../v2/motion.mjs';
export const stride = 1.45652;
// Relax the arms on slower walks while preserving the original leg and foot arcs.
const swing = (speed) => Math.max(0.78, Math.min(1, 0.78 + (speed - 1) * 0.35));
const ease = (x) => x * x * (3 - 2 * x);
const fixed = { stride, waitFrames: 134, nativeEyes: true };
export function profile(adjusted) {
  if (!adjusted) return fixed;
  return {
    ...fixed,
    swing,
    transition(name, blend) {
      // The supporting leg takes the load first. Let the gaze and wrists
      // finish the look-around as the body begins to travel.
      if (/Head|Neck|Eye/.test(name)) return ease(Math.max(0, (blend - 0.22) / 0.78));
      if (/UpperArm|Forearm|Hand|Finger/.test(name)) return ease(Math.max(0, (blend - 0.1) / 0.9));
      return blend;
    },
  };
}
function sample(actor, state) {
  actor.pose(state);
  const shoes = [];
  const floor = actor.height(shoes);
  return { floor, points: shoes.map(([z, y, x]) => [state.travel + z, y - floor, x]) };
}
// Recover both lateral load transfer and non-linear forward displacement
// from the supporting shoe. Keep a periodic table after acceleration.
export function calibrate(actor, speed, waiting) {
  // Infer the distance covered by one loop from the inverse motion of the
  // supporting sole. The stock clip length is the first estimate.
  const initial = table(actor, speed, waiting, stride);
  return table(actor, speed, waiting, stride + initial.residual);
}
function table(actor, speed, waiting, length) {
  const launch = 72,
    cycle = 180;
  let residual;
  let last;
  const curve = [[0, 0]];
  for (let i = 0; i <= launch + cycle; i++) {
    const t =
      waiting +
      (Math.min(1, i / launch) * 0.6) / speed +
      (Math.max(0, i - launch) * length) / (cycle * speed);
    const { points } = sample(actor, { ...route(t, speed, waiting), speed, stride: length });
    if (last) curve.push([0, 2].map((axis, k) => curve[i - 1][k] - contactDelta(last, points, axis)));
    last = points;
  }
  for (const axis of [0, 1]) {
    const error = curve.at(-1)[axis] - curve[launch][axis];
    if (!axis) residual = error;
    for (let i = 1; i <= cycle; i++) curve[launch + i][axis] -= (error * i) / cycle;
  }
  return {
    stride: length,
    residual,
    at: (travel) => {
      const f =
        travel < 0.3 ? launch * Math.sqrt(travel / 0.3) : launch + cycle * (((travel - 0.3) / length) % 1);
      const i = Math.min(Math.floor(f), curve.length - 2);
      return curve[i].map((n, k) => n + (curve[i + 1][k] - n) * (f - i));
    },
  };
}
export function measure(actors, speed, wait, count) {
  const adjust = calibrate(actors[1], speed, wait);
  const last = [];
  return Array.from({ length: count }, (_, i) => {
    const state = route(i / 60, speed, wait);
    const [dx, dz] = adjust.at(state.travel);
    const row = [dx, dz];
    for (const [index, actor] of actors.entries()) {
      const { floor, points } = sample(actor, index ? { ...state, speed, stride: adjust.stride } : state);
      if (index)
        for (const point of points) {
          point[0] += dx;
          point[2] += dz;
        }
      row.push(floor, ...[0, 2].map((axis) => (i ? contactDelta(last[index], points, axis) : 0)));
      last[index] = points;
    }
    return [...row, adjust.stride];
  });
}
