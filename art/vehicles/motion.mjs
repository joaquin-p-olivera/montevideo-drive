export const radius = 16;
// Positive distance travels toward +X, steering toward +Z. The rear axle
// midpoint traces the reference arc. Each hub has a distinct path radius.
export function hubPose(x, z, distance, r = radius) {
  const lateral = r - z,
    forward = x + 1.3;
  return {
    steer: Math.atan2(forward, lateral),
    roll: ((distance / r) * Math.hypot(lateral, forward)) / 0.31,
  };
}
