import { carry, loseBalance } from './balance.js';

// East/north metres. Keep the same bodies between the pedestrian update
// (up to 1/30 s) and the player's 120 Hz substeps, independent of packing.
const separation = 0.56; // walker radius 0.31 + pedestrian torso 0.25
const unit = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => unit(x) ** 2 * (3 - 2 * unit(x));

export function personalSpace() {
  const near = new Map();
  let player,
    frame = 0;
  let stumble;
  // A pedestrian already on the ground finishes getting up if the player
  // gets into a car. No new contacts can start with an absent walker.
  const absent = { pos: { x: -1e6, y: -1e6 }, vx: 0, vy: 0 };
  const velocity = { x: 0, y: 0 };

  function reset() {
    if (player) player.contacts = null;
    stumble = null;
    near.clear();
    player = null;
  }

  function begin(walker, dt = 0) {
    if (walker !== player || (walker && !walker.contacts)) {
      // Reattaching after driving keeps the recoveries retained below.
      // Replacing or teleporting an active walker still resets all contacts.
      if (walker && player) reset();
      else if (!walker) {
        if (player) player.contacts = null;
        stumble = null;
        for (const [p, b] of near) if (!b.balance && !b.returning) near.delete(p);
      }
      player = walker;
      if (walker)
        walker.contacts = {
          slide,
          get stumble() {
            return stumble;
          },
        };
    }
    if (stumble) {
      stumble.age += dt;
      if (stumble.age >= stumble.duration) stumble = null;
    }
    frame++;
  }

  // Constrain only the inward velocity. Let the normal ground/vehicle
  // solver validate the resulting tangent, including when using Rapier.
  function slide(pos, vx, vy, dt) {
    if (!near.size) return;
    for (const b of near.values()) {
      let dx = b.x - pos.x,
        dy = b.y - pos.y;
      const r = b.balance;
      // A prone character occupies a longer footprint than a standing one.
      if (r?.fall && r.age > 0.54 && r.age < 2.48) {
        const along = Math.max(-0.41, Math.min(0.52, -dx * r.dx - dy * r.dy));
        dx += along * r.dx;
        dy += along * r.dy;
      }
      const distance = Math.hypot(dx, dy);
      if (distance > separation + 0.06 || !distance || Math.abs(pos.z - b.z) > 1.4) continue;
      const nx = dx / distance,
        ny = dy / distance;
      const closing = vx * nx + vy * ny;
      const removed = closing - Math.max(0, distance - separation) / dt;
      if (removed <= 0) continue;
      if (!b.balance) b.impulse = Math.max(b.impulse, closing);
      vx -= removed * nx;
      vy -= removed * ny;
    }
    velocity.x = vx;
    velocity.y = vy;
    return velocity;
  }

  function place(p, x, y, z, yaw, dt) {
    const { pos, vx, vy, physics } = player ?? absent;
    let b = near.get(p);
    if (
      !b?.balance &&
      !b?.returning &&
      (Math.abs(pos.x - x) > 4 || Math.abs(pos.y - y) > 4 || Math.abs(pos.z - z) > 1.4)
    )
      return;
    if (!b) {
      b = {
        x,
        y,
        z,
        ox: 0,
        oy: 0,
        side: 0,
        avoid: 0,
        watch: 0,
        age: 2,
        brush: 0,
        ready: true,
        impulse: 0,
        strength: 0,
        pushX: 0,
        pushY: 0,
      };
      near.set(p, b);
    }
    b.frame = frame;
    b.age += dt;
    b.watch = Math.max(0, b.watch - dt);
    b.avoid = Math.max(0, b.avoid - dt);
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const dx = pos.x - x,
      dy = pos.y - y;
    const distance = Math.hypot(pos.x - b.x, pos.y - b.y);
    const ahead = dx * c + dy * s;
    const left = dy * c - dx * s;
    const pace = p.pause > 0 ? 0 : (p.walkSpeed ?? p.speed);
    const rx = vx - pace * c,
      ry = vy - pace * s;
    const eta = -(dx * rx + dy * ry) / Math.max(0.01, rx * rx + ry * ry);
    const miss = Math.hypot(dx + eta * rx, dy + eta * ry);
    // Commit to a side before a face-to-face meeting. A player coming
    // from behind is only noticed on contact. Never dodge across a signal.
    if (
      !b.balance &&
      ahead > 0 &&
      eta > 0 &&
      eta < 0.78 &&
      miss < 0.77 &&
      !p.path.dir &&
      !p.escape &&
      !p.social
    ) {
      if (!b.avoid) b.side = left + eta * (ry * c - rx * s) < 0 ? 1 : -1;
      b.avoid = 0.52;
    }
    // One reaction per pass, even with a movement key held against a
    // blocked pedestrian. Release only after the two bodies separate.
    if (!b.balance && distance > 1.1 && !b.watch) b.ready = true;
    if ((b.impulse > 0.45 || distance < 0.73) && b.ready) {
      b.ready = false;
      if (!b.avoid) b.side = left < 0 ? 1 : -1;
      b.watch = 1.2;
      b.age = 0;
    }
    if (b.impulse > 0.45 && b.age < 0.25 && b.impulse > b.strength) {
      const d = Math.max(0.01, distance);
      b.strength = b.impulse;
      b.pushX = (b.x - pos.x) / d;
      b.pushY = (b.y - pos.y) / d;
      b.watch = 1.7;
      b.avoid = 0.62;
    }
    // A crossing, an evasive manoeuvre and a paired walk keep their own
    // progression. Do not stop either member in the road or split a pair.
    const free = !p.escape && !p.path.dir && !p.social && !p.pair;
    if (!free && b.balance) {
      b.balance = null;
      b.wait = false;
    }
    if (
      player &&
      !b.balance &&
      free &&
      (b.transfer || (b.impulse > 2.1 && b.strength > 2.1 && b.age < 0.25))
    ) {
      const secondary = !!b.transfer && b.impulse <= 2.1;
      if (secondary) {
        Object.assign(b, b.transfer, { age: 0, ready: false });
      }
      const r = loseBalance(b, yaw, physics, secondary);
      b.balance = r;
      b.watch = r.duration + 0.38;
      b.avoid = 0;
      b.returning = false;
      b.side = r.side;
      if (!secondary && !stumble && player.grounded && b.strength > 3.1) {
        stumble = { ...r, fall: false, brace: false, duration: 0.94, side: -r.side, front: 1 };
      }
    }
    b.transfer = null;
    b.impulse = 0;
    const force = unit((b.strength - 0.6) / 4.5);
    const stagger = force * ease(b.age / 0.18) * (1 - ease((b.age - 0.24) / 0.54));
    const side = b.side * 0.74 * ease(b.avoid / 0.4);
    const rate = 1 - Math.exp(-dt * 7);
    const step = Math.min(1.25 * dt, Math.abs(side));
    const tx = -s * side + 0.48 * b.pushX * stagger;
    const ty = c * side + 0.48 * b.pushY * stagger;
    const blend = Math.min(
      rate,
      (step + dt * (0.95 + force)) / Math.max(0.001, Math.hypot(tx - b.ox, ty - b.oy))
    );
    let u = x + b.ox + (tx - b.ox) * blend,
      v = y + b.oy + (ty - b.oy) * blend;
    const r = b.balance;
    if (r) {
      r.age += dt;
      const travel = carry(r);
      u = r.x + r.dx * travel;
      v = r.y + r.dy * travel;
    } else if (b.returning) {
      // Spend forward displacement as the route catches up. Approaching
      // the centre line by lerping the whole offset would slide backwards.
      const along = b.ox * c + b.oy * s;
      const correction = Math.max(-0.92 * dt, Math.min(0.92 * dt, b.oy * c - b.ox * s));
      const advance = Math.max(0, (x - b.routeX) * c + (y - b.routeY) * s);
      // On a stop or pivot keep the bounded blend above until the offset
      // is small. F also refreshes the scene with dt=0 and no advance.
      if (advance > 0 && along >= -0.01) {
        const consume = Math.min(advance * 0.55, Math.max(0, along));
        u = x + b.ox - consume * c + correction * s;
        v = y + b.oy - consume * s - correction * c;
      }
      if (dt > 0 && Math.hypot(b.ox, b.oy) < 0.02) b.returning = false;
    }
    b.routeX = x;
    b.routeY = y;
    // Reserve each resolved stance for the rest of this pedestrian tick.
    // When a shoulder dodge would move into a neighbour, move around
    // them, with the player's disc taking precedence in a tight gap.
    for (const other of near.values()) {
      if (other === b || other.frame !== frame || Math.abs(z - other.z) > 1.4) continue;
      const gap = Math.hypot(u - other.x, v - other.y);
      if (gap >= 0.5) continue;
      const angle = gap > 0.001 ? Math.atan2(v - other.y, u - other.x) : yaw + Math.PI / 2;
      u = other.x + 0.5 * Math.cos(angle);
      v = other.y + 0.5 * Math.sin(angle);
      if (Math.hypot(u - pos.x, v - pos.y) < separation) {
        // The two circle intersections are the nearest legal shoulders.
        const dx = other.x - pos.x,
          dy = other.y - pos.y;
        const base = Math.atan2(dy, dx);
        const span = Math.hypot(dx, dy);
        const bend = Math.acos(unit((span * span + separation ** 2 - 0.25) / (2 * separation * span)));
        const side = (b.y - pos.y) * dx - (b.x - pos.x) * dy < 0 ? -1 : 1;
        u = pos.x + separation * Math.cos(base + side * bend);
        v = pos.y + separation * Math.sin(base + side * bend);
      }
    }
    // Move the yielding pedestrian, never teleport the player. In a blocked
    // passage keep the last free stance and stop advancing the route.
    const d = Math.hypot(u - pos.x, v - pos.y);
    if (d < separation) {
      const angle = d > 0.001 ? Math.atan2(v - pos.y, u - pos.x) : yaw + Math.PI / 2;
      u = pos.x + separation * Math.cos(angle);
      v = pos.y + separation * Math.sin(angle);
    }
    if (physics && (u !== x || v !== y)) {
      // Reject an obstructed sidestep, but don't pin an otherwise clear
      // path just because there is a wall or parked car alongside it.
      if (!physics.canStand(u, v) || Math.abs(physics.floorAt(u, v) - z) > 0.24) {
        const clear = !r && Math.hypot(dx, dy) >= separation && physics.canStand(x, y);
        u = clear ? x : b.x;
        v = clear ? y : b.y;
      }
    }
    b.x = u;
    b.y = v;
    const floor = !physics || (u === x && v === y) ? z : physics.floorAt(u, v);
    b.z = Number.isFinite(floor) && Math.abs(floor - z) < 0.24 ? floor : z;
    b.ox = u - x;
    b.oy = v - y;
    if (r && r.age >= r.duration) {
      b.balance = null;
      b.returning = true;
    }
    b.wait = !!b.balance || (!r && (b.age < 0.18 * force || b.ox * c + b.oy * s < -0.14));
    b.shock = force * ease(b.age / 0.12) * (1 - ease((b.age - 0.16) / 0.46));
    const tuck = b.side * Math.max(ease(b.avoid / 0.42), ease(b.watch / 1.1));
    b.brush += (tuck - b.brush) * (1 - Math.exp(-dt * 11));
    if (Math.abs(b.brush) < 0.002) b.brush = 0;
    b.frown = force * ease((b.age - 0.18) / 0.3) * ease(b.watch / 0.6);
    const attention = Math.max(ease(b.watch / 0.7), 0.5 * ease(b.avoid / 0.4));
    b.follow = -b.side * attention * Math.min(1.35, Math.abs(Math.atan2(left - side, ahead)));
    if (!b.watch) b.strength = 0;
    return b;
  }
  return {
    reset,
    begin,
    place,
    get: (p) => near.get(p),
    end() {
      for (const [p, b] of near) if (b.frame !== frame) near.delete(p);
      if (!player) return;
      // Decide after all stances are known so the receiving walker can have
      // either ID. A weaker, single-hop impulse cannot cascade indefinitely.
      for (const b of near.values()) {
        const r = b.balance;
        if (!r || r.secondary || r.transferred || r.age > 0.65 || r.strength < 3.4) continue;
        let nearest,
          distance = 0.63;
        for (const other of near.values()) {
          if (b === other || other.balance || other.transfer || !other.ready || Math.abs(other.z - b.z) > 0.6)
            continue;
          const x = other.x - b.x,
            y = other.y - b.y;
          const d = Math.hypot(x, y);
          if (d < distance && x * r.dx + y * r.dy > d * 0.45) {
            nearest = other;
            distance = d;
          }
        }
        if (nearest) {
          nearest.transfer = {
            pushX: (nearest.x - b.x) / distance,
            pushY: (nearest.y - b.y) / distance,
            strength: 0.54 * r.strength,
          };
          r.transferred = true;
        }
      }
    },
  };
}
