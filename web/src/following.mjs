// Distances in metres along a directed route. Equal positions are not ahead;
// equal candidates retain fleet order, matching the optional batch backend.
export function findLeaders(cars, out) {
  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];
    let best = Infinity;
    out[i] = -1;
    for (let j = 0; j < cars.length; j++) {
      const other = cars[j];
      if (other.edge === car.edge && other.forward === car.forward &&
          other.s > car.s && other.s < best) {
        best = other.s;
        out[i] = j;
      }
    }
  }
  return out;
}

// Leave a standstill buffer and allow 0.45 s reaction time. Assume the
// leader has already been braking for 0.65 s, then solve for the speed
// that lets both vehicles stop with that buffer intact.
// As the gap closes, the braking rate tapers off instead of snapping to zero.
export function followingLimit(gap, leaderSpeed) {
  const available = gap - 1.4;
  if (available <= 0.1) return 0;
  const brake = 3.2;
  const reserve = brake * 0.45;
  const ahead = Math.max(0, leaderSpeed - brake * 0.65);
  return Math.sqrt(reserve ** 2 + ahead ** 2 + 2 * brake * available) - reserve;
}
