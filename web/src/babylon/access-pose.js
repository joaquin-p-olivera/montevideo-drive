import { Quaternion as Q, Vector3 as V } from '@babylonjs/core';
import { hingeX, hingeZ, wheelAxis, wheelHub } from './elysee-doors.js';

const mix = (a, b, t) => a + (b - a) * t;
const ease = (t, a, b) => {
  const u = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
const position = (n) => n.computeWorldMatrix(true).getTranslation();
const point = (v, m) => V.TransformCoordinates(v, m);
const vector = (v, m) => V.TransformNormal(v, m);

// Two rigid segments, with a preferred knee/elbow direction. Never scale
// a bone to meet a distant contact, even when the curb changes height.
function aim(joint, tip, direction) {
  const inv = joint.parent.computeWorldMatrix(true).clone().invert();
  const from = vector(position(tip).subtract(position(joint)), inv).normalize();
  const to = vector(direction, inv).normalize();
  const r = joint.rotationQuaternion;
  r.copyFrom(Q.FromUnitVectorsToRef(from, to, Q.Identity()).multiply(r));
}
function bend([root, middle, end], target, pole) {
  const a = position(root),
    b = position(middle),
    c = position(end);
  const u = V.Distance(a, b),
    v = V.Distance(b, c);
  const axis = target.subtract(a);
  const d = Math.min(u + v - 0.0001, Math.max(Math.abs(u - v) + 0.0001, axis.length()));
  axis.normalize();
  const along = (u * u - v * v + d * d) / (2 * d);
  const normal = pole.subtract(axis.scale(V.Dot(pole, axis))).normalize();
  aim(root, middle, axis.scale(along).add(normal.scale(Math.sqrt(Math.max(0, u * u - along * along)))));
  aim(middle, end, target.subtract(position(middle)));
}

// The F08 palm points along local X and flexes about Z on both sides.
// Keep the knuckles outside the rim and wrap the four fingers back around it.
function grip(hand, fingers, side, spin, body, strength) {
  const inv = hand.parent.computeWorldMatrix(true).clone().invert();
  const local = (v) => vector(vector(v, body), inv).normalize();
  const x = local(wheelAxis);
  const y = local(new V(0, 0, side).rotateByQuaternionToRef(spin, V.Zero()));
  const target = Q.RotationQuaternionFromAxis(x, y, V.Cross(x, y));
  const q = hand.rotationQuaternion;
  Q.SlerpToRef(q, target, strength, q);
  for (const { node, curl, rest } of fingers) {
    Q.SlerpToRef(rest, curl, strength, node.rotationQuaternion);
  }
}

// Work in the sprung body's frame: X forward, Y up, -Z driver side.
// One reversible timeline. 0 is seated, 1 is GE's validated standing pose.
export function accessPose(actor, hero) {
  const nodes = new Map(actor.assets.transformNodes.map((n) => [n.name, n]));
  const joint = (name) => nodes.get('Bip01 ' + name);
  const sides = [1, -1].map((side) => {
    const link = (name) => joint((side === 1 ? 'L ' : 'R ') + name);
    const fingers = [];
    for (let i = 1; i <= 4; i++) {
      for (const [suffix, angle] of [
        ['', 0.64],
        ['1', 1.17],
        ['2', 0.7],
      ]) {
        const node = link('Finger' + i + suffix);
        const rest = node.rotationQuaternion.clone();
        const curl = Q.RotationAxis(V.Forward(), angle);
        fingers.push({ node, rest, curl });
      }
    }
    return {
      fingers,
      side,
      leg: ['Thigh', 'Calf', 'Foot', 'Toe0'].map(link),
      arm: ['UpperArm', 'Forearm', 'Hand'].map(link),
    };
  });
  const root = actor.mesh;
  const pelvis = joint('Pelvis');
  const curb = new V(0.26, 0, -1.65);
  // While seated only these joint rotations move. Restore them from the
  // neutral wait sample before solving, leaving the floor contacts untouched.
  const upper = [joint('Spine1'), joint('Neck'), joint('Head'), ...sides.flatMap((s) => s.arm)].map(
    (node) => ({ node, neutral: node.rotationQuaternion.clone() })
  );
  const brows = ['LInner', 'LOuter', 'RInner', 'ROuter'].map((prefix) => {
    const node = joint(prefix + 'Eyebrow');
    return { node, x: node.position.x };
  });
  function pose(motion, t = 0, side = 1, stand = curb, heading = 0, riding = false) {
    const seated = 1 - ease(t, 0, 0.22);
    const spin = Q.RotationAxis(wheelAxis, -motion.wheel);
    hero.steering.rotationQuaternion = spin;
    const door = hero.doors[side === 1 ? 0 : 1];
    const open = ease(t, 0.045, 0.27) - ease(t, 0.72, 0.9);
    door.rotation.y = open ? -side * 1.12 * open : 0;
    const body = hero.shell.computeWorldMatrix(true);
    const local = (x, y, out) => new V(x, y, -side * out);
    const swivel = ease(t, 0.19, 0.45),
      rise = ease(t, 0.34, 0.62);
    const clear = ease(t, 0.53, 0.76),
      release = ease(t, 0.86, 1);
    const reach = ease(t, 0.65, 0.81) - ease(t, 0.88, 0.985);
    const weight = ease(t, 0.08, 0.36) - ease(t, 0.45, 0.65);
    const slide = side === 1 ? 0 : 1 - ease(t, 0, 0.21);
    const seat = 0.367 - 0.734 * slide;
    if (riding) {
      for (const { node, x } of brows) node.position.x = x;
      for (const { node, neutral } of upper) node.rotationQuaternion.copyFrom(neutral);
    } else {
      const inv = body.clone().invert();
      const across = seat + 0.32 * swivel + 0.49 * rise + 0.15 * clear - 0.06 * reach;
      const yaw = side * (1.24 * swivel - 2.45 * clear);
      const turn = heading - yaw;
      root.parent = hero.shell;
      root.setEnabled(true);
      root.rotation.y = yaw + release * Math.atan2(Math.sin(turn), Math.cos(turn));
      root.position.setAll(0);
      actor.pose('wait', 0);
      const origin = local(0.25 - 0.52 * clear, 0.588 + 0.318 * rise + stand.y * rise - 0.09 * reach, across);
      const goal = V.Lerp(origin, stand.add(new V(0, 0.906, 0)), release);
      root.position.copyFrom(goal.subtract(point(position(pelvis), inv)));
    }
    const forward = new V(Math.cos(root.rotation.y), 0, -Math.sin(root.rotation.y));
    const lean = 0.57 * weight + 0.41 * reach;
    const trunk = forward.scale(Math.sin(lean) - 0.08 * (1 - rise)).add(new V(0, Math.cos(lean), 0));
    if (!riding) aim(joint('Spine'), joint('Spine1'), vector(trunk, body));
    // Both thighs branch from Spine. Lean one joint higher so that
    // even a sudden stop cannot swing the driver's feet off the floor.
    if (seated) {
      const pitch = motion.lean + 0.006 * Math.sin(1.8 * motion.time);
      joint('Spine1').rotationQuaternion.multiplyInPlace(
        Q.RotationYawPitchRoll(seated * motion.sway, 0, seated * pitch)
      );
    }
    aim(
      joint('Neck'),
      joint('Head'),
      vector(forward.scale(0.22 + 0.42 * weight + 0.41 * reach).add(V.Up()), body)
    );
    if (seated) {
      actor.face.look(motion.time, 1, motion.brace * seated, {
        yaw: motion.look * seated,
        gaze: motion.eyes * seated,
      });
      const nod = seated * (motion.lean * 0.56 + motion.brace * 0.048);
      joint('Head').rotationQuaternion.multiplyInPlace(Q.RotationAxis(V.Forward(), nod));
    }
    for (const { side: limb, leg, arm, fingers } of sides) {
      const outside = limb === side;
      if (!riding) {
        const lift = ease(t, outside ? 0.17 : 0.29, outside ? 0.43 : 0.56);
        const step = ease(t, outside ? 0.61 : 0.54, outside ? 0.78 : 0.71);
        const leave = ease(t, outside ? 0.84 : 0.89, outside ? 0.965 : 1);
        const foot = local(
          mix(mix(0.84, outside ? 0.23 : 0.46, lift), outside ? -0.16 : -0.38, step),
          mix(0.36, stand.y + 0.103, lift) +
            0.17 * Math.sin(lift * Math.PI) +
            0.07 * Math.sin(step * Math.PI),
          mix(mix(seat + (outside ? 0.11 : -0.11), outside ? 1.35 : 1.1, lift), outside ? 1.39 : 1.22, step)
        );
        const rest = stand.add(
          new V(-0.02 - 0.1 * limb * Math.sin(heading), 0.103, -0.1 * limb * Math.cos(heading))
        );
        const ankle = V.Lerp(foot, rest, leave);
        ankle.y += 0.065 * Math.sin(leave * Math.PI);
        const pole = forward.add(new V(0, 0.3, -limb * 0.13));
        bend(leg, point(ankle, body), vector(pole, body));
        aim(leg[2], leg[3], vector(forward.add(new V(0, -0.73, 0)), body));
      }
      const offset = new V(-0.074, 0.043, -0.153 * limb);
      const wheel = offset.rotateByQuaternionToRef(spin, V.Zero()).addInPlace(wheelHub);
      let hand = point(wheel, body);
      if (t) hand = V.Lerp(hand, position(arm[2]), ease(t, 0, 0.27));
      // Grasp the inner pull during the initial swing and the exterior
      // handle on the return, both in the actual rotating door frame.
      const inner = ease(t, 0, 0.11) - ease(t, 0.25, 0.38);
      const outer = ease(t, 0.59, 0.73) - ease(t, 0.91, 0.99);
      const grab = outside ? inner + outer : 0;
      if (grab > 0) {
        const pull = inner > 0 ? local(hingeX - 0.45, 0.8, hingeZ - 0.14) : local(-0.065, 0.84, 0.91);
        hand = V.Lerp(hand, point(pull, door.computeWorldMatrix(true)), grab);
      }
      const elbow = forward.scale(-0.64).add(new V(0, -1, -limb * 0.48));
      bend(arm, hand, vector(elbow, body));
      if (seated) grip(arm[2], fingers, limb, spin, body, seated);
    }
  }
  return {
    access: pose,
    drive: (motion) => pose(motion, 0, 1, curb, 0, true),
  };
}
