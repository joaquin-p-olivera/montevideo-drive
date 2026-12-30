import { impacts, witness } from './impact.js';
// Display-only state. Neither the route nor the packed instance index is an identity.
const active = new WeakMap();
const horns = new WeakSet();
const clamp = (x, min = 0, max = 1) => Math.max(min, Math.min(max, x));
const smooth = (x) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};
export function honk(traffic) {
  if (traffic.player?.mesh.visible && !traffic.player.parked) {
    horns.add(traffic);
    traffic.pedestrianHorn = true;
  }
}
export function reactionFrame(traffic) {
  return active.get(traffic)?.frame ?? [];
}
export function resetReactions(traffic) {
  traffic.pedestrianHorn = false;
  horns.delete(traffic);
  active.delete(traffic);
}

// East/north metres. Project relative movement onto each vehicle's heading.
// The shape already includes bumper overhang. Ignore traffic receding behind us.
function notice(p, body, speed, braking, bus, horn, source) {
  const dx = body.x - p.x,
    dy = body.y - p.y;
  const d2 = dx * dx + dy * dy;
  if (d2 > 22 * 22) return;
  const d = Math.sqrt(d2);
  const angle = Math.atan2(dy, dx) - p.yaw;
  const turn = clamp(Math.atan2(Math.sin(angle), Math.cos(angle)), -1.16, 1.16);
  const c = Math.cos(body.heading),
    s = Math.sin(body.heading);
  const vx = speed * c - p.vx,
    vy = speed * s - p.vy;
  const closing = -(dx * vx + dy * vy) / Math.max(0.1, d);
  const eta = clamp(-(dx * vx + dy * vy) / Math.max(0.01, vx * vx + vy * vy), 0, 2);
  const x = dx + vx * eta,
    y = dy + vy * eta;
  const clearance = Math.hypot(
    Math.max(0, Math.abs(x * c + y * s) - body.half),
    Math.max(0, Math.abs(y * c - x * s) - body.width)
  );
  let kind, priority;
  if (horn && d < 16) {
    kind = 'horn';
    priority = 6;
  } else if (bus && d < 12) {
    kind = 'bus';
    priority = 2;
  } else if (Math.abs(speed) > 0.65 && closing > 0.4 && eta > 0) {
    if (braking && d < 10 && clearance < 3) {
      kind = 'brake';
      priority = 5;
    } else if (clearance < 1.25 && eta < 1.35) {
      kind = 'danger';
      priority = 4;
    } else if (clearance < 4.5 && d < 15) {
      kind = 'approach';
      priority = 1;
    }
  }
  if (priority && (priority > p.priority || (priority === p.priority && d < p.distance))) {
    Object.assign(p, { kind, priority, distance: d, direction: turn, source });
  }
}
function respond(p, time, id) {
  const dt = time - p.time;
  const urgent = p.priority >= 4;
  if (p.kind === 'horn' || (urgent && time >= p.ready && p.previous !== p.kind)) {
    p.onset = time + 0.09 + ((id * 37) % 17) * 0.012;
    p.ready = time + 2;
    p.strength = (p.kind === 'horn' ? 1 : 0.76) * clamp(1.22 - p.distance / 22, 0.4, 1);
    p.look = p.direction;
    p.event = p.kind;
    p.origin = p.source;
  }
  const age = time - p.onset;
  // A horn prompts a glance, not the same recoil as a near miss. Let the
  // shoulders settle before the gaze returns to the direction of travel.
  const horn = p.event === 'horn' && age < 1.52;
  const reflex = horn
    ? 0.65 * smooth(age / 0.29) * (1 - smooth((age - 0.34) / 0.61))
    : smooth(age / 0.15) * (1 - smooth((age - 0.31) / 0.72));
  p.startle = reflex * p.strength;
  const focus = age >= 0 && age < (horn ? 1.52 : 0.74);
  const gaze = age < 0 ? 0 : focus ? p.look : (p.direction ?? 0) * (p.priority >= 2 ? 0.83 : 0.53);
  const lean = age < 0 ? 0 : focus ? -p.strength * 0.24 : p.kind === 'danger' ? -0.11 : 0;
  const weight = 1 - Math.exp(-dt * (focus ? 12 : 5));
  const glance = horn && focus ? smooth(age / 0.52) * (1 - smooth((age - 0.79) / 0.73)) : 0;
  const target = horn && focus ? 0.73 * gaze * glance : gaze;
  const limit = dt * (horn ? 2.3 : 3.8);
  p.turn += clamp(weight * (target - p.turn), -limit, limit);
  p.lean += weight * ((horn && focus ? -0.07 * p.startle : lean) - p.lean);
  p.previous = p.kind;
  p.reason =
    age < (horn ? 1.52 : 1.03) ? p.event : (p.kind ?? (Math.abs(p.turn) > 0.02 ? 'recover' : 'idle'));
  p.actor = age < (horn ? 1.52 : 1.03) ? p.origin : p.source;
  p.time = time;
}
export function updateReactions(people, eye, time, braking) {
  const traffic = people.traffic;
  let group = active.get(traffic);
  if (!group || time < group.time) {
    group = { memory: new WeakMap(), speeds: new WeakMap(), frame: [], time };
    active.set(traffic, group);
  }
  const { memory, frame, speeds } = group;
  const horn = horns.delete(traffic);
  // A camera-only update must not consume a speed delta or advance the reflex.
  const elapsed = time - group.time;
  for (const car of traffic.cars) {
    const last = speeds.get(car);
    if (!last) speeds.set(car, { speed: car.v, braking: false });
    else if (elapsed > 0) {
      last.braking = elapsed <= 0.5 && (last.speed - car.v) / elapsed > 2;
      last.speed = car.v;
    }
  }
  const player = traffic.player;
  const driver =
    player?.mesh.visible && !player.parked
      ? { ...player.vehicleShape, x: player.pos.x, y: player.pos.y, heading: player.heading }
      : null;

  frame.length = 0;
  const poses = people.torso.instanceMatrix.array;
  for (let i = 0; i < people.torso.count; i++) {
    const id = people._packed[i],
      walker = people.people[id],
      k = 16 * i;
    const x = poses[k + 12],
      y = -poses[k + 14];
    if ((eye.x - x) ** 2 + (eye.y - y) ** 2 > 26 ** 2) continue;
    let p = memory.get(walker);
    if (!p || time - p.time > 0.5 || Math.hypot(p.x - x, p.y - y) > 2) {
      p = {
        time,
        x,
        y,
        turn: 0,
        lean: 0,
        startle: 0,
        strength: 0,
        travel: walker.travel,
        stoppedAt: time,
        onset: -Infinity,
        ready: -Infinity,
        vx: 0,
        vy: 0,
      };
      memory.set(walker, p);
    }
    const dt = time - p.time;
    if (dt > 0) {
      const stopped = walker.travel === p.travel;
      if (stopped && !p.stopped) p.stoppedAt = time;
      p.stopped = stopped;
      p.travel = walker.travel;
      p.vx = (x - p.x) / dt;
      p.vy = (y - p.y) / dt;
    }
    Object.assign(p, { x, y, z: poses[k + 13], yaw: Math.atan2(-poses[k + 2], poses[k]), id, i });
    p.ragdoll = false;
    frame.push(p);
  }
  impacts(frame, driver, traffic, time, elapsed);
  for (const p of frame) {
    if (p.time === time && p.reason && !horn) continue;
    p.priority = 0;
    p.kind = p.direction = p.source = undefined;
    if (driver) notice(p, driver, player.v, braking, false, horn, 'player');
    for (const car of traffic.cars)
      if (car.body)
        notice(
          p,
          car.body,
          car.v,
          speeds.get(car).braking,
          car.bus && car.boarding !== undefined && Math.abs(car.boarding - car.s) < 12,
          false,
          car.bus ? 'bus' : 'traffic'
        );
    witness(p, frame, time);
    for (const other of frame) {
      if (p.priority >= 2 || p === other) continue;
      const dx = other.x - p.x,
        dy = other.y - p.y;
      if (dx * dx + dy * dy > 2.5 ** 2 || Math.cos(p.yaw - other.yaw) > -0.45) continue;
      if (dx * (p.vx - other.vx) + dy * (p.vy - other.vy) > 0.12) {
        p.kind = 'pass';
        p.direction = Math.sign(dy * Math.cos(p.yaw) - dx * Math.sin(p.yaw)) * 0.72;
        p.priority = 2;
        p.source = 'walker';
      }
    }
    const walker = people.people[p.id],
      path = walker.path;
    if (!p.priority && p.stopped && path?.dir) {
      const curb = path.lengths[walker.dir > 0 ? path.start : path.end];
      if (Math.abs(walker.s - curb) < 0.01) {
        p.kind = 'crossing';
        p.direction = 0.96 * Math.sin((time - p.stoppedAt) * 2);
      }
    }
    const body = people.space?.get(walker);
    // Keep the existing head turn rate limit. A nearby vehicle or a fall
    // has priority over following the player after a brush.
    p.encounter = null;
    if (body && !p.hit && p.priority < 4 && (body.brush || body.watch)) {
      p.encounter = body;
      p.direction = body.follow;
      p.priority = 3;
      p.source = 'onFoot';
      p.kind = body.balance?.kind ?? (body.strength > 2.6 ? 'bump' : body.watch ? 'brush' : 'yield');
    }
    respond(p, time, p.id);
    if (p.encounter) p.startle = Math.max(p.startle, body.shock * 0.87);
  }

  group.time = time;
  people.reactions = memory;
  return frame;
}

// Rotate the rigid upper body and both parts of each arm as one unit
// around the hips, after the district renderer has read the original gait.
export function articulate(people, frame, replaced) {
  for (const p of frame) {
    if (replaced?.has(p.i) || Math.abs(p.turn) + Math.abs(p.lean) + p.startle < 0.001) continue;
    const k = 16 * p.i,
      a = people.torso.instanceMatrix.array;
    const x = a[k + 12],
      y = a[k + 13] + 0.92 * a[k + 5],
      z = a[k + 14];
    const tilt = p.lean - 0.12 * p.startle,
      ct = Math.cos(tilt),
      st = Math.sin(tilt);
    const ch = Math.cos(p.yaw),
      sh = Math.sin(p.yaw);
    const cr = Math.cos(p.yaw + 0.56 * p.turn),
      sr = Math.sin(p.yaw + 0.56 * p.turn);
    function rotate(mesh, i) {
      const m = mesh.instanceMatrix.array;
      for (let j = 0; j < 4; j++) {
        const n = i * 16 + 4 * j;
        const u = m[n] - (j === 3 ? x : 0),
          v = m[n + 1] - (j === 3 ? y : 0),
          w = m[n + 2] - (j === 3 ? z : 0);
        const forward = u * ch - w * sh,
          lateral = u * sh + w * ch;
        const pitched = forward * ct - v * st;
        m[n] = pitched * cr + lateral * sr + (j === 3 ? x : 0);
        m[n + 1] = forward * st + v * ct + (j === 3 ? y : 0);
        m[n + 2] = lateral * cr - pitched * sr + (j === 3 ? z : 0);
      }
    }
    for (const i of [2 * p.i, 2 * p.i + 1]) {
      rotate(people.arms, i);
      rotate(people.forearms, i);
    }
    rotate(people.torso, p.i);
  }
}
