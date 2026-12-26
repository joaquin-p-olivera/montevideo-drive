import { TransformNode, Vector3 as V, Quaternion as Q } from '@babylonjs/core';
import { socialRig } from './social.js';
import { streetProps } from './street-props.js';

const clamp = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => x * x * (3 - 2 * x);
export const ramp = (t, a, b) => ease(clamp((t - a) / (b - a)));
export const pulse = (t, a, b, c, d) => ramp(t, a, b) * (1 - ramp(t, c, d));
const mix = V.Lerp;
const origin = (node) => node.computeWorldMatrix(true).getTranslation();

// Distance with 0.35 s of acceleration and braking. The feet use the same
// odometer as the route, even when the camera skips ahead.
export function travel(t, start, end, length) {
  const dt = end - start,
    x = Math.min(dt, Math.max(0, t - start)),
    a = 0.35;
  return (
    (length * (x < a ? (x * x) / (2 * a) : x > dt - a ? dt - a - (dt - x) ** 2 / (2 * a) : x - a / 2)) /
    (dt - a)
  );
}

export function performer(person, root) {
  const rig = socialRig(person, person.motionKey);
  const nodes = new Map(person.assets.transformNodes.map((n) => [n.name, n]));
  const joint = (name) => nodes.get('Bip01 ' + name);
  const actor = person.mesh;
  actor.parent = root;
  const face = () =>
    V.TransformNormal(
      new V(Math.cos(actor.rotation.y), 0, -Math.sin(actor.rotation.y)),
      root.computeWorldMatrix(true)
    ).normalize();

  function place(x, z, yaw, metres, walking, t) {
    actor.position.set(x, 0, z);
    actor.rotation.y = yaw;
    const stride =
      ((person.motionKey === 'resident' ? 1.45652 : 1.21404) * person.entry.height) / person.entry.bind;
    person.pose('walk', (metres / stride) % 1, 'wait', 0.018 * (1 - Math.cos(t * 1.8)), 1 - walking);
    person.face?.look(t, 1);
  }
  function lean(amount) {
    for (const [name, fraction] of [
      ['Spine', 0.42],
      ['Spine1', 0.32],
      ['Spine2', 0.26],
      ['Neck', 0.52],
    ]) {
      const n = joint(name);
      const inv = n.parent.computeWorldMatrix(true).clone().invert();
      const axis = V.TransformNormal(V.Cross(V.Up(), face()), inv).normalize();
      n.rotationQuaternion.copyFrom(Q.RotationAxis(axis, amount * fraction).multiply(n.rotationQuaternion));
    }
  }
  function reach(side, target, w, open = false) {
    if (w <= 0) return;
    const hand = joint(side + ' Hand');
    const f = face();
    const direction = target.subtract(origin(joint(side + ' Forearm'))).normalize();
    const aim = mix(f, direction, 0.36).normalize();
    rig.reach(side, target.subtract(aim.scale(0.097)), aim, w, open);
    if (open) {
      const axis = V.TransformNormal(aim, hand.parent.computeWorldMatrix(true).clone().invert()).normalize();
      hand.rotationQuaternion.copyFrom(Q.RotationAxis(axis, w * 1.37).multiply(hand.rotationQuaternion));
    }
  }
  return { place, lean, reach, talk: rig.talk, hand: (side) => origin(joint(side + ' Finger2')) };
}

export function streetLife(scene, ricardo, passer, { curb = 0, passSide = 1 } = {}) {
  const root = new TransformNode('Vida en la vereda', scene);
  const bin = new TransformNode('Depósito', scene);
  bin.parent = root;
  bin.position.y = -curb;
  const props = streetProps(scene, bin);
  const { lid, bag, coin, litter } = props;
  for (const m of [bag, coin, ...litter]) m.parent = root;
  const a = performer(ricardo, root),
    b = performer(passer, root);
  const world = (p) => V.TransformCoordinates(p, root.computeWorldMatrix(true));
  const inside = new V(0.22, 1.235 - curb, 0.358),
    raised = new V(0.265, 1.694 - curb, 0.407),
    over = new V(0.36, 1.693 - curb, 0.796),
    release = new V(0.555, 0.987, 0.984);
  function sample(t, distance = 0, donate = true) {
    const approach = travel(t, 0, 3.8, 4.05),
      leave = travel(t, 16.3, 18.1, 1.58),
      exit = travel(t, 25.6, 32, 7.9);
    const arrival = travel(t, 14.8, 20, 6.04),
      past = travel(t, 25, 32, 8.34);
    const turn = ramp(t, 15.1, 16.62);
    a.place(
      -0.16 * turn - passSide * 0.35 * ramp(t, 25.5, 26.6),
      4.92 - approach + leave + exit,
      Math.PI * (0.5 - turn),
      approach + leave + exit,
      pulse(t, 0, 0.29, 3.46, 3.8) + pulse(t, 16.3, 16.65, 17.75, 18.1) + ramp(t, 25.6, 25.98),
      t
    );
    b.place(
      0.016 + (passSide > 0 ? 1.48 : -1.42) * ramp(t, 25, 26.85),
      9.29 - arrival - past,
      Math.PI / 2 +
        0.16 * pulse(t, 19.45, 20.15, 24.8, 25.6) -
        passSide * 0.75 * pulse(t, 24.9, 25.32, 26.37, 26.9),
      arrival + past,
      pulse(t, 14.8, 15.15, 19.65, 20) + ramp(t, 25, 25.35),
      t
    );
    const open = pulse(t, 4.35, 5.85, 12.3, 13.72);
    lid.rotation.x = -1.096 * open;
    const search = pulse(t, 5.7, 6.64, 8.93, 10.25);
    const inspect = pulse(t, 13.85, 14.28, 14.68, 15.29);
    a.lean(
      0.21 * pulse(t, 3.9, 5.57, 12.68, 14.1) +
        search * (0.43 + 0.061 * Math.sin(t * 6)) +
        0.36 * inspect +
        0.12 * pulse(t, 20.25, 21, 23.42, 24.65)
    );
    const handle = V.TransformCoordinates(new V(-0.23, -0.048, 0.65), lid.computeWorldMatrix(true));
    a.reach('L', handle, pulse(t, 3.75, 4.32, 13.75, 14.31));
    const knot = mix(
      mix(mix(inside, raised, ramp(t, 9.02, 10.51)), over, ramp(t, 10.51, 11.57)),
      release,
      ramp(t, 11.57, 12.84)
    );
    const rummage = pulse(t, 6, 6.55, 8.28, 8.98);
    const right = knot.add(
      new V(0.113 * Math.cos(5 * t), 0.11 + 0.075 * Math.sin(7 * t), 0.06 * Math.sin(t * 4)).scale(rummage)
    );
    const grasp = pulse(t, 5.7, 6.53, 12.92, 13.6);
    a.reach('R', world(right), grasp);
    // Once clear of the rim the bag falls freely, bounces and settles.
    const elapsed = Math.max(0, t - 12.93),
      impact = Math.sqrt((2 * (release.y - 0.388)) / 9.81);
    const fall = Math.min(elapsed, impact);
    bag.position.copyFrom(knot);
    bag.position.y -= 4.905 * fall * fall;
    bag.position.x += 0.25 * fall;
    const bounce = Math.min(0.17, Math.max(0, elapsed - impact));
    bag.position.y += 4.905 * bounce * (0.17 - bounce);
    bag.rotation.z = 0.095 * pulse(t, 9.1, 10.2, 12.6, 13.25) * Math.sin(t * 5);
    bag.setEnabled(true);
    litter.forEach((m, i) => {
      const u = clamp((elapsed - impact) / (0.46 + i * 0.075));
      m.setEnabled(u > 0);
      m.position.set(
        0.65 + (0.23 - i * 0.16) * u,
        (i === 1 ? 0.033 : 0.008) + (0.13 + 0.52 * u) * (1 - u),
        1.04 + (0.12 + 0.12 * i) * u
      );
      m.rotation.set((1 - u) * 4, i + u * 2, i === 1 ? u * 5 : 0);
    });
    const ask = pulse(t, 19.62, 20.54, 23.72, 24.72),
      answer = pulse(t, 21.32, 22.43, 23.37, 24.19);
    a.talk(t - 19, 0.75 * ask, 0.058 * ask * Math.sin(t * 5));
    b.talk(t - 21, 0.5 * answer, 0.102 * answer * Math.sin(t * 5));
    b.lean(0.1 * answer);
    const palm = new V(-0.152, 1.047 + 0.031 * Math.sin((t - 22.8) * 4), 2.895);
    const carry = ramp(t, 23.12, 24.47);
    const receive = mix(palm, new V(-0.36, 0.967, 2.601), carry);
    a.reach('R', world(receive), pulse(t, 19.7, 20.66, 24.4, 25.14), true);
    const offer = mix(new V(0.205, 0.913, 3.2), palm.add(new V(0.02, 0.065, 0.007)), ramp(t, 21.95, 22.95));
    if (donate) b.reach('R', world(offer), pulse(t, 21.2, 21.89, 23.12, 24.15));
    else b.reach('R', world(new V(0.057, 1.34, 3.075)), answer, true);
    coin.setEnabled(donate && t >= 21.83 && t < 24.49);
    if (coin.isEnabled()) {
      const local = root.computeWorldMatrix(true).clone().invert();
      const give = V.TransformCoordinates(b.hand('R'), local);
      const take = V.TransformCoordinates(a.hand('R'), local).add(new V(0, 0.017, 0));
      coin.position.copyFrom(mix(give, take, ramp(t, 22.96, 23.12)));
    }
    for (const p of [ricardo, passer]) p.detail(distance);
  }
  return { root, props, sample, a, b };
}
