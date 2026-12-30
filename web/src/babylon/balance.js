// Survey coordinates in metres. Resolve the loss of balance once, on the
// contact normal, rather than reclassifying it as the two bodies separate.
const smooth = (v) => {
  const t = Math.max(0, Math.min(1, v));
  return t * t * (3 - 2 * t);
};

export function loseBalance(b, yaw, physics, secondary = false) {
  const { x, y, pushX, pushY, strength } = b;
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const front = pushX * c + pushY * s;
  const left = pushY * c - pushX * s;
  const direction = Math.abs(front) > 0.64 ? (front > 0 ? 'forward' : 'back') : 'side';
  const side = Math.abs(left) > 0.04 ? Math.sign(left) : b.side || 1;
  // Roll away from the runner's centre line, leaving room for the next step.
  const bias = Math.abs(front) * side * 0.52;
  const length = Math.hypot(pushX - s * bias, pushY + c * bias);
  const dx = (pushX - s * bias) / length,
    dy = (pushY + c * bias) / length;
  const heavy = strength >= 4.55 && !secondary;
  const reach = heavy ? 1.03 : Math.min(0.75, strength * 0.17);
  const floor = physics.floorAt(x, y);
  // Reserve space for the hands and head as well as the pelvis. A drop
  // or a steep grade is not a vertical surface that can support a hand.
  let room = 0,
    wall = false;
  const probe = heavy ? reach + 0.74 : reach;
  const n = Math.ceil(probe / 0.16);
  for (let i = 1; i <= n; i++) {
    const step = (probe * i) / n;
    const u = x + dx * step,
      v = y + dy * step;
    if (!(Math.abs(physics.floorAt(u, v) - floor) <= 0.24)) break;
    if (!physics.canStand(u, v)) {
      // canStand probes a 31 cm rim. Check beyond the centre so that
      // the rim reaching a ledge first cannot turn a drop into a wall.
      wall = Math.abs(physics.floorAt(u + 0.36 * dx, v + 0.36 * dy) - floor) <= 0.24;
      break;
    }
    room = step;
  }
  const fall = heavy && room >= probe - 1e-5;
  const brace = wall && !fall && room < reach + 0.3;
  return {
    age: 0,
    duration: fall ? 3.72 : brace ? 1.64 : 1.35,
    x,
    y,
    dx,
    dy,
    side,
    direction,
    front,
    strength,
    fall,
    brace,
    secondary,
    reach: Math.min(reach, brace && front > 0 ? Math.max(0, room - 0.32) : room),
    kind: fall ? 'fall-' + direction : brace ? 'brace' : secondary ? 'chain' : 'trip',
  };
}

// The first step arrests most of the momentum. The second lands under the
// hips. Keep the landing point fixed during the kneel and push back up.
export function carry(r) {
  const age = r.age;
  if (r.fall) return r.reach * (0.56 * smooth(age / 0.36) + 0.44 * smooth((age - 0.22) / 0.61));
  if (r.brace) return r.reach * smooth(age / 0.42) * (1 - 0.4 * smooth((age - 0.72) / 0.68));
  return (
    r.reach *
    (0.58 * smooth(age / 0.32) + 0.32 * smooth((age - 0.25) / 0.38) + 0.1 * smooth((age - 0.59) / 0.32))
  );
}
