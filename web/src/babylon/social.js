import { Quaternion as Q, Vector3 as V } from '@babylonjs/core';
import { mateSeconds } from '../sidewalk-behavior.mjs';
import clips from './social-clips.json' with { type: 'json' };
import { mateSet } from './mate.js';

const ramp = (t, a, b) => {
  const x = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
const pulse = (t, a, b, c, d) => ramp(t, a, b) * (1 - ramp(t, c, d));
const origin = (n) => n.computeWorldMatrix(true).getTranslation();
const align = (from, to) => Q.FromUnitVectorsToRef(from.normalizeToNew(), to.normalizeToNew(), Q.Identity());
const mix = V.Lerp;

export function socialRig({ mesh, assets, pose, face }, key) {
  const groups = assets?.animationGroups;
  const wait = groups?.find((group) => group.name === 'wait');
  if (!wait) return null;
  // Only pose channels that the loader restores on every sample.
  const joints = new Map(
    groups.flatMap((group) =>
      group.targetedAnimations
        .filter((track) => track.animation.targetProperty === 'rotationQuaternion')
        .map((track) => [track.target.name, track.target])
    )
  );
  for (const name of [
    'Head',
    'MUpperLip',
    'MBottomLip',
    ...['R', 'L'].flatMap((side) =>
      ['UpperArm', 'Forearm', 'Hand', 'Finger2'].map((bone) => side + ' ' + bone)
    ),
  ])
    if (!joints.has('Bip01 ' + name)) return null;
  function listen(time) {
    // The full rest animation scans the road. Use the neutral opening
    // when looking at a companion, including on camera-only updates.
    const phase = 0.016 * (1 - Math.cos(time * 2));
    if (pose) {
      pose('wait', phase);
      face?.look(time, 0.82);
    } else
      for (const { target, animation } of wait.targetedAnimations) {
        if (animation.targetProperty === 'rotationQuaternion')
          target.rotationQuaternion.copyFrom(animation.evaluate(phase * wait.to));
      }
  }
  const get = (name) => joints.get('Bip01 ' + name);
  const tracks = Object.entries(clips[key])
    .map(([name, keys]) => [joints.get(name), keys])
    .filter(([node]) => node);
  function talk(t, weight, nod, tense = false) {
    for (const [node, keys] of tracks) {
      const f = Math.min(keys.length - 1.001, Math.max(0, t * 6)),
        i = Math.floor(f);
      const sample = Q.Slerp(Q.FromArray(keys[i]), Q.FromArray(keys[i + 1]), f - i);
      const q = node.rotationQuaternion;
      Q.SlerpToRef(q, sample, weight, q);
    }
    get('Head').rotationQuaternion.multiplyInPlace(Q.RotationAxis(V.Forward(), nod));
    if (face) face.speak(t, weight, tense);
    else
      get('MJaw')?.rotationQuaternion.multiplyInPlace(
        Q.RotationAxis(V.Forward(), weight * 0.085 * Math.abs(Math.sin(t * 10)))
      );
  }
  function point(joint, tip, direction, weight) {
    const inv = joint.parent.computeWorldMatrix(true).clone().invert();
    const from = V.TransformNormal(origin(tip).subtract(origin(joint)), inv);
    const to = V.TransformNormal(direction, inv);
    const q = joint.rotationQuaternion;
    Q.SlerpToRef(q, align(from, to).multiply(q), weight, q);
  }
  // Solve the elbow in the plane of the shoulder, wrist and outward pole.
  function reach(side, target, forward, weight, openPalm = false) {
    if (!weight) return;
    const upper = get(side + ' UpperArm'),
      lower = get(side + ' Forearm'),
      hand = get(side + ' Hand');
    const a = origin(upper),
      b = origin(lower),
      c = origin(hand);
    const u = V.Distance(a, b),
      v = V.Distance(b, c);
    const dir = target.subtract(a);
    const d = Math.max(Math.abs(u - v) + 0.001, Math.min(dir.length(), u + v - 0.001));
    dir.normalize();
    const pole = V.Cross(forward, V.Up())
      .scale(side === 'R' ? 0.6 : -0.6)
      .add(V.Down());
    const normal = pole.subtract(dir.scale(V.Dot(pole, dir))).normalize();
    const along = (u * u - v * v + d * d) / (2 * d);
    point(
      upper,
      lower,
      dir.scale(along).add(normal.scale(Math.sqrt(Math.max(0, u * u - along * along)))),
      weight
    );
    point(lower, hand, target.subtract(origin(lower)), weight);
    point(hand, get(side + ' Finger2'), forward, weight);
    if (side === 'R' && !openPalm)
      for (const [name, value] of Object.entries(clips.grip)) {
        const q = joints.get(name)?.rotationQuaternion;
        if (q) Q.SlerpToRef(q, Q.FromArray(value), weight, q);
      }
  }
  return {
    mesh,
    listen,
    talk,
    reach,
    lip: () => mix(origin(get('MUpperLip')), origin(get('MBottomLip')), 0.5),
    create: encounter,
  };
}

function encounter(scene) {
  let set;
  function hide() {
    if (set) for (const part of Object.values(set)) part.setEnabled(false);
  }
  function pose(a, b, p) {
    const t = p.social - p.pause;
    const round = p.social === mateSeconds;
    const engaged = pulse(t, 0.45, 1, p.social - 1, p.social - 0.45);
    const reply = pulse(t, 3.7, 4.45, 7.4, 8.1);
    const beat = 0.075 * Math.sin(5 * t) * Math.sin(1.5 * t) * engaged;
    const glance = round ? pulse(t, 1, 1.58, 4.7, 5.32) + pulse(t, 9.3, 10.1, 11.8, 12.54) : 0;
    a.talk(t > 6 ? t - 7 : t, engaged * (1 - reply) * (round ? 0.22 : 0.9), reply * beat + 0.34 * glance);
    b.talk(
      t - 3.6,
      engaged * reply * (round ? 0.16 : 0.9),
      (1 - reply) * beat + 0.24 * glance + (round ? 0.19 * pulse(t, 5.4, 6.4, 8.6, 9.3) : 0)
    );
    if (!round || engaged === 0) {
      hide();
      return;
    }
    set ??= mateSet(scene);
    const { mate, straw, flask } = set;
    for (const part of Object.values(set)) {
      part.setEnabled(true);
      part.scaling.setAll(engaged);
    }
    const start = a.mesh.position,
      end = b.mesh.position;
    const f = end.subtract(start);
    f.y = 0;
    f.normalize();
    const side = V.Cross(f, V.Up());
    const at = (x, y, z) => start.add(f.scale(x)).add(side.scale(z)).add(V.Up().scale(y));
    const h = (1.09 * (a.mesh.scaling.y + b.mesh.scaling.y)) / 2;
    const home = at(0.31, h, 0.055),
      shared = at(0.42, h + 0.095, 0),
      away = at(0.53, h, -0.09);
    const give = pulse(t, 3.2, 4.35, 10.8, 12);
    const take = pulse(t, 4.75, 5.85, 9.55, 10.4);
    const sip = pulse(t, 5.95, 7.23, 8.25, 9.5);
    const lip = b.lip();
    const drink = lip.add(f.scale(-0.092)).add(V.Down().scale(0.171));
    const cup = mix(mix(mix(home, shared, give), away, take), drink, sip);
    mate.position.copyFrom(cup);
    straw.position.copyFrom(cup);
    straw.rotationQuaternion = align(
      V.Up(),
      mix(V.Up().add(f.scale(-0.36)), lip.subtract(cup).normalize(), sip)
    );
    // Overlapping grips at each handoff keep one vessel on a continuous
    // path. Solve the arms only after both idle poses and lip positions exist.
    const receive = pulse(t, 3.46, 4.34, 10.81, 11.65);
    const release = pulse(t, 4.75, 5.58, 9.53, 10.38);
    a.reach('R', cup.subtract(f.scale(0.114)).add(V.Down().scale(0.022)), f, engaged * (1 - release));
    b.reach('R', cup.add(f.scale(0.114)).add(V.Down().scale(0.024)), f.negate(), engaged * receive);
    const pour = pulse(t, 1.25, 2.02, 2.55, 3.14);
    const axis = mix(V.Up(), side.scale(0.95).add(V.Down().scale(0.31)), pour).normalize();
    const spout = mix(at(0.24, h + 0.18, -0.235), home.add(V.Up().scale(0.094)).add(f.scale(0.018)), pour);
    flask.rotationQuaternion = align(V.Up(), axis).multiply(Q.RotationAxis(V.Up(), Math.atan2(f.x, f.z)));
    flask.position.copyFrom(spout.subtract(axis.scale(0.186)));
    a.reach('L', flask.position.subtract(f.scale(0.192)), f, engaged);
  }
  return { pose, hide };
}
