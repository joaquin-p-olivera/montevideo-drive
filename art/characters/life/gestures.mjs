import { Quaternion as Q, Vector3 as V } from '@babylonjs/core';
import { align } from './objects.mjs';

export function ramp(t, start, end) {
  const x = Math.max(0, Math.min(1, (t - start) / (end - start)));
  return x * x * (3 - 2 * x);
}
export function gestures(model, id, props, clips) {
  const root = model.meshes[0];
  const nodes = new Map(model.transformNodes.map((n) => [n.name.replace('Bip01 ', ''), n]));
  const get = (k) => nodes.get(k);
  const world = (n) => n.computeWorldMatrix(true);
  const origin = (n) => world(n).getTranslation();
  const local = (n) => V.TransformCoordinates(origin(get(n)), world(root).clone().invert());
  const targets = [...nodes].filter(([key]) =>
    /^(Spine|Head|Neck|[LR] |MJaw|MUpperLip|MBottomLip)/.test(key)
  );
  function layer(name, frame, weight = 1, mask = () => true) {
    const clip = clips[name];
    const f = Math.max(0, Math.min(clip.last, frame)),
      i = Math.floor(f);
    for (const [key, n] of targets) {
      const track = clip.tracks[n.name];
      if (!track || !mask(key)) continue;
      const q = Q.FromArray(track[i] || track[0]);
      if (track[i + 1]) Q.SlerpToRef(q, Q.FromArray(track[i + 1]), f - i, q);
      Q.SlerpToRef(n.rotationQuaternion, q, weight, n.rotationQuaternion);
    }
  }
  function aim(name, child, dir) {
    const joint = get(name);
    const inverse = world(joint.parent).clone().invert();
    const here = V.TransformNormal(origin(get(child)).subtract(origin(joint)), inverse);
    const goal = V.TransformNormal(V.TransformNormal(dir, world(root)), inverse);
    joint.rotationQuaternion = align(here, goal).multiply(joint.rotationQuaternion);
  }
  const { node, straw, flask } = props;
  return (t, move) => {
    if (id === 3) {
      // Stop the bottle gesture before wrist tilt. Let the straw span the remaining distance.
      const phase = t % 7.5;
      const sip = ramp(phase, 0.86, 2.62) * (1 - ramp(phase, 4.02, 5.69));
      layer('m_drink_idle', t * 30);
      layer('m_drink_drinking', 65 + 55 * sip + 0.6 * Math.sin(t * 3), ramp(sip, 0, 0.4));
      aim('L UpperArm', 'L Forearm', new V(0.105, -0.29, 0.052));
      aim('L Forearm', 'L Hand', new V(-0.13, 0.025, 0.26));
      aim('L Hand', 'L Finger2', new V(-0.08, -0.005, 0.075));
      const elbow = local('L Forearm');
      flask.position.copyFrom(elbow.add(new V(-0.102, 0.095, 0.055)));
      flask.rotation.x = 0.31;
      const grip = local('R Finger02')
        .add(local('R Finger1'))
        .add(local('R Finger21'))
        .scale(1 / 3);
      node.position.copyFrom(grip.add(new V(0.002, -0.014, 0)));
      const lip = local('MUpperLip').add(local('MBottomLip')).scale(0.5);
      const target = lip.subtract(node.position);
      const direction = V.Lerp(new V(0.31, 0.79, -0.54), target.normalizeToNew(), sip).normalize();
      straw.rotationQuaternion = align(V.Up(), direction);
      const slide = ramp(sip, 0.91, 1) * (target.length() - 0.1945);
      straw.position.copyFrom(direction.scale(slide));
      return { sip, gap: V.Distance(target, direction.scale(0.1945 + slide)), reach: target.length() };
    }
    if (id === 0) {
      layer('f_cell_phone_textmessage', 210 + 30 * (t % 13), 1, (k) => !k.startsWith('L '));
      const center = local('R Finger2').add(local('R Finger02')).scale(0.5);
      node.position.copyFrom(center.add(new V(0.003, 0.017, 0.015)));
      node.rotation.set(0.38, 0.22, -0.16);
    }
    if (id === 6) {
      layer('f_hold_bag_idle_01', 40 + t * 30, 0.92, (k) => k.startsWith('R '));
      node.position.copyFrom(local('R Finger21').add(new V(0.012, 0.012, 0)));
      node.rotation.x = 0.12 * Math.sin(t * 5);
    }
    if (id === 2) layer('f_idle_waiting_01', t * 30 + 515);
    if (id === 5) {
      const f = (t % 10) * 30;
      layer('m_idle_waiting_01', 1030 + f, ramp(f, 0, 20) * (1 - ramp(f, 255, 300)));
      const wrist = local('L Hand'),
        forearm = local('L Forearm');
      node.position.copyFrom(V.Lerp(wrist, forearm, 0.15));
      node.rotationQuaternion = align(V.Up(), wrist.subtract(forearm));
    }
    if (id === 1 || id === 4) {
      const speaker = id === 1;
      const weight =
        (speaker ? 1 - ramp(t, 3.4, 4.4) + ramp(t, 8, 9) : ramp(t, 3.4, 4.4) - ramp(t, 8, 9)) * (1 - move);
      layer(
        speaker ? 'm_gestic_talk_relaxed_01' : 'f_gestic_talk_neutral_01',
        speaker ? 135 + t * 30 : 62 + t * 30,
        weight
      );
      const head = get('Head');
      head.rotationQuaternion.multiplyInPlace(
        Q.RotationAxis(V.Forward(), 0.065 * Math.sin(t * 4) * (1 - weight))
      );
    }
    if (id === 7) {
      const s = t % 8;
      layer('m_idle_look_around_02', Math.min(s * 30, 135), 1 - move);
      get('Head').rotationQuaternion.multiplyInPlace(
        Q.RotationAxis(V.Right(), 0.49 * Math.sin(s * 1.63) * (1 - move))
      );
    }
    return {};
  };
}
