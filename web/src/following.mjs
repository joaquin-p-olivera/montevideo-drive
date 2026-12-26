// Distances in metres along a directed route. Equal positions are not ahead;
// equal candidates retain fleet order, matching the optional batch backend.
export function findLeaders(cars, out) {
  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];
    let best = Infinity;
    out[i] = -1;
    for (let j = 0; j < cars.length; j++) {
      const other = cars[j];
      if (other.edge === car.edge && other.forward === car.forward && other.s > car.s && other.s < best) {
        best = other.s;
        out[i] = j;
      }
    }
  }
  return out;
}

// Leave a standstill buffer and allow 0.45 s reaction time. Assume the
// leader is braking over the prediction interval, then solve for the
// speed that lets both vehicles stop with that buffer intact.
// As the gap closes, the braking rate tapers off instead of snapping to zero.
function limit(gap, leaderSpeed, brake, prediction) {
  const available = gap - 1.4;
  if (available <= 0.1) return 0;
  const reserve = brake * 0.45;
  const ahead = Math.max(0, leaderSpeed - brake * prediction);
  return Math.sqrt(reserve ** 2 + ahead ** 2 + 2 * brake * available) - reserve;
}

export function followingLimit(gap, leaderSpeed) {
  return limit(gap, leaderSpeed, 3.2, 0.65);
}

// Prefer earlier, gentler braking in a moving queue. At 11 m/s, matching
// the leader requires ~18 m bumper-to-bumper, including the standstill
// buffer. The original safety limit still applies to every vehicle.
export function cruiseLimit(gap, leaderSpeed, speed, dt) {
  const brake = 2.4;
  const comfort = Math.max(speed - brake * dt, limit(gap, leaderSpeed, brake, 1.2));
  return Math.min(followingLimit(gap, leaderSpeed), comfort);
}
