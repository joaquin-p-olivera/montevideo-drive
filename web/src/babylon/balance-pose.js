import { Vector3 as V } from '@babylonjs/core';

const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const world = (node) => node.computeWorldMatrix(true).getTranslation();

// Apply after locomotion, using the same anatomical hinges as vehicle impacts.
// All angles are relative to the neutral rig, in degrees. Never scale a bone.
export function balancePose(actor, { nodes, rotate }, r, sample, player = false) {
  const { age, duration, side, fall, brace, direction } = r;
  const ramp = (a, b) => smooth((age - a) / (b - a));
  const pulse = (a, b, c) => ramp(a, b) * (1 - ramp(b, c));
  const blend = ramp(0, 0.17) * (1 - ramp(duration - 0.39, duration));
  if (!blend) return;
  const root = nodes.Pelvis;
  const scale = actor.mesh.scaling.y;
  const rest = world(root);
  const force = Math.min(1, r.strength / 4.5);
  const forward = direction === 'forward';
  const lateral = direction === 'side';
  const weight = player ? 0.74 : force;
  const recoil = weight * pulse(0, 0.24, fall ? 0.69 : 0.96);
  const wall = brace ? ramp(0.1, 0.43) * (1 - ramp(0.86, 1.48)) : 0;
  // Take two uneven steps, the second shorter than the first. For a hard
  // landing the hands come out before the knees touch.
  const lead = pulse(0.01, 0.16, 0.34);
  const trail = fall ? 0 : pulse(0.26, 0.43, 0.67);
  const last = fall || brace || player ? 0 : pulse(0.58, 0.73, 0.91) * 0.53;
  const descend = fall ? ramp(0.24, 0.83) : 0;
  const prop = ramp(1.38, 2.13);
  const gather = ramp(2.04, 2.73);
  const rise = ramp(2.66, 3.56);
  const down = descend * (1 - prop);
  const kneel = descend * prop * (1 - gather);
  const push = gather * (1 - rise);
  const protect = fall ? pulse(0.14, 0.49, 0.86) : 0;
  const compress = fall ? pulse(0.69, 0.88, 1.23) : 0;
  const front = player ? 1 : r.front;
  const tip = -front * (17 * recoil + 12 * wall);
  const pitch =
    tip + (forward ? -78 : lateral ? -9 : 87) * down + (forward ? -47 : lateral ? 5 : 32) * kneel - 18 * push;
  const roll = -side * ((lateral ? 81 : forward ? 4 : 1) * down + (lateral ? 26 : 3) * kneel + 7 * recoil);
  const twist = side * (lateral ? 17 : 5) * (down + kneel);
  rotate('Pelvis', blend, pitch, roll, twist);
  rotate('Spine', blend, 0);
  const curl = -8 * recoil - 7 * wall - (forward ? 9 : lateral ? 14 : 7) * down - 13 * kneel - 14 * push;
  rotate('Spine1', blend, curl * 0.54);
  rotate('Spine2', blend, curl * 0.46);
  rotate('Neck', blend, -8 * protect + (forward ? 10 : -9) * down + 10 * push);
  rotate('Head', blend, 6 * recoil + (forward ? 8 : -6) * down - 5 * compress, 0, -7 * side * kneel);
  for (const [name, sign] of [
    ['L ', 1],
    ['R ', -1],
  ]) {
    const first = sign === side;
    const step = first ? lead + last : trail;
    const stride = (first ? 1 : -1) * (lead - trail + last);
    const bend =
      9 +
      26 * recoil +
      28 * step +
      20 * wall +
      (forward ? 87 : lateral ? (first ? 31 : 53) : first ? 51 : 25) * down +
      (first ? 100 : 86) * kneel +
      (first ? 90 : 106) * push;
    const hip =
      5 +
      (14 + 11 * front) * recoil +
      14 * wall +
      17 * step +
      21 * stride +
      (forward ? 75 : lateral ? (first ? 24 : 43) : first ? 28 : 11) * down +
      (forward ? (first ? 108 : 42) : first ? 94 : 72) * kneel +
      (first ? 109 : 91) * push;
    rotate(name + 'Thigh', blend, hip, sign * (6 * recoil + 5 * wall + 4 * push + (lateral ? -8 : 5) * down));
    rotate(name + 'Calf', blend, -Math.min(125, bend));
    rotate(name + 'Foot', blend, Math.max(-30, Math.min(30, bend - hip - pitch)) - (forward ? 46 * down : 0));
    const reach = forward ? 1 : lateral ? (first ? 0.6 : 0.36) : 0;
    const arm =
      (player ? 41 : 36) * recoil -
      14 * stride +
      43 * protect * reach +
      (front > 0 ? 72 : -22) * wall +
      (forward ? 59 : lateral ? (first ? 71 : 31) : 12) * down +
      (forward ? 32 : -28) * kneel +
      21 * push;
    const spread = 7 + 32 * recoil + 17 * wall + 12 * protect + (lateral && first ? -15 : 10) * down;
    rotate(name + 'Clavicle', blend, 0);
    rotate(name + 'UpperArm', blend, arm, sign * spread, lateral && first ? -sign * 16 * down : 0);
    rotate(
      name + 'Forearm',
      blend,
      11 +
        36 * recoil +
        18 * wall +
        12 * protect +
        (forward ? 20 + 8 * compress : lateral ? 32 : -7) * down +
        10 * kneel +
        14 * push
    );
  }

  // Support the full body on the highest contact plane. Use the ankle AND
  // toe on the way in, then the palms, knees or hip throughout the landing.
  let lift = -Infinity;
  function support(name, clearance) {
    const p = world(nodes[name]);
    const base = actor.mesh.position.y;
    const y = sample?.(p.x, p.z);
    const floor = Number.isFinite(y) && Math.abs(y - base) < 0.48 ? y : base;
    lift = Math.max(lift, floor + clearance * scale - p.y);
  }
  support('Pelvis', 0.145);
  support('Spine2', 0.15);
  support('Head', 0.157);
  for (const name of ['L ', 'R ']) {
    support(name + 'Foot', 0.096);
    support(name + 'Toe0', 0.012);
    support(name + 'Calf', 0.078);
    support(name + 'Forearm', 0.07);
    support(name + 'Hand', 0.081);
    support(name + 'UpperArm', 0.09);
  }
  rest.y += lift * blend;
  root.position.copyFrom(V.TransformCoordinates(rest, root.parent.computeWorldMatrix(true).clone().invert()));
}
