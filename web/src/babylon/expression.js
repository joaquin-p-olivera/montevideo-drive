import { Quaternion as Q, Vector3 as V } from '@babylonjs/core';

const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const windowAt = (t, a, b, c, d) => ease((t - a) / (b - a)) * ease((d - t) / (d - c));
const xAxis = V.Right(),
  zAxis = V.Forward();

// Apply only after the base pose has restored all targeted channels.
// In Rocketbox head space X points up, Y forward and Z toward the left.
export function expression(assets, entry) {
  const nodes = new Map(assets.transformNodes.map((n) => [n.name, n]));
  const joint = (name) => nodes.get('Bip01 ' + name);
  const seed = Array.from(entry.key).reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 97, 0) / 97;
  const sign = seed > 0.5 ? 1 : -1;
  const sides = ['L', 'R'].map((side, i) => {
    const eye = joint(side + 'Eye'),
      top = joint(side + 'EyeBlinkTop'),
      bottom = joint(side + 'EyeBlinkBottom');
    return {
      direction: i ? -1 : 1,
      eye,
      top,
      bottom,
      open: top.position.clone(),
      lower: bottom.position.clone(),
      forward: eye.rotationQuaternion.clone(),
      inner: joint(side + 'InnerEyebrow'),
      outer: joint(side + 'OuterEyebrow'),
      mouth: joint(side + 'MouthCorner'),
      cheek: joint(side + 'Cheek'),
    };
  });
  const turn = (name, axis, angle) =>
    joint(name).rotationQuaternion.multiplyInPlace(Q.RotationAxis(axis, angle));

  function look(t, attention = 0, alarm = 0, focusTarget) {
    const time = t + seed * 0.93;
    const beat = time % (3.3 + seed * 0.85);
    const blink = windowAt(beat, 1.24, 1.317, 1.353, 1.49);
    const drift = time % 7.7;
    const scan = windowAt(drift, 0.78, 1.32, 2.21, 2.9) - 0.63 * windowAt(drift, 4.85, 5.44, 6.02, 6.7);
    const focus = windowAt(drift, 0.62, 0.76, 2, 2.18) - 0.63 * windowAt(drift, 4.67, 4.8, 5.92, 6.1);
    const gaze = focusTarget?.gaze ?? sign * (0.17 * focus - 0.092 * scan) * (1 - 0.78 * attention);
    const angle = focusTarget?.yaw ?? sign * 0.205 * scan * (1 - 0.72 * attention);
    const breath = Math.sin(t * 1.72 + seed * 6.28);
    turn('Head', xAxis, angle * 0.67);
    turn('Neck', xAxis, angle * 0.33);
    turn('Head', zAxis, 0.019 * breath + 0.026 * scan);
    for (const { eye, top, bottom, open, lower, forward, inner, outer } of sides) {
      const shift = Q.RotationAxis(xAxis, gaze).multiply(Q.RotationAxis(zAxis, 0.019 * Math.sin(3 * time)));
      eye.rotationQuaternion.copyFrom(shift.multiply(forward));
      const relaxed = (0.0016 + 0.00036 * breath) * (1 - alarm);
      const close = (open.x - lower.x) * 0.98;
      top.position.copyFrom(open);
      bottom.position.copyFrom(lower);
      top.position.x -= relaxed * (1 - blink) + 0.76 * close * blink;
      top.position.y += 0.002 * blink;
      bottom.position.x += 0.24 * close * blink + 0.0004 * (1 - blink);
      inner.position.x += 0.00055 * breath + 0.0026 * alarm;
      outer.position.x += 0.0007 * breath + 0.0021 * alarm;
    }
  }
  function move(t, phase, standing, run, reaction) {
    const alarm = Math.min(1, Math.max(0, reaction?.startle ?? 0));
    const occupied = Math.min(1, Math.abs(reaction?.turn ?? 0) * 3 + alarm + run);
    look(t, occupied, alarm);
    // Raised brows at impact give way to a frown during the look back.
    const frown = reaction?.encounter?.frown;
    if (frown) {
      joint('MMiddleEyebrow').position.x -= 0.003 * frown;
      for (const { inner, mouth } of sides) {
        inner.position.x -= 0.004 * frown;
        mouth.position.x -= 0.002 * frown;
      }
    }
    const breath = Math.sin(t * 1.72 + seed * 6.28);
    const sway = Math.sin(phase * 2 * Math.PI + seed * 0.37);
    const walking = (1 - standing) * (1 - run);
    const settle = standing * (1 - occupied) * Math.sin(t * 0.93 + seed * 5);
    // Hips and feet retain their authored trajectory. Shoulders trail trunk
    // rotation and the neck counters the twice-per-stride head pitch.
    turn('Spine1', zAxis, 0.012 * breath + 0.019 * walking);
    turn('Spine2', xAxis, 0.046 * walking * sway + 0.039 * settle);
    turn('Spine2', V.Up(), 0.024 * walking * sway + 0.021 * settle);
    turn('Head', zAxis, -0.012 * breath - 0.02 * walking * Math.cos(phase * 4 * Math.PI));
    for (const side of ['L', 'R']) {
      const dir = side === 'L' ? 1 : -1;
      turn(
        side + ' Clavicle',
        zAxis,
        0.018 * breath + dir * 0.052 * walking * Math.sin(phase * 2 * Math.PI - 0.43)
      );
      turn(side + ' Forearm', zAxis, -0.044 * walking * (1 + dir * sway) * (0.65 + seed * 0.5));
    }
  }
  function speak(t, w, tense) {
    // Short closures break up syllables. A phrase lifts one brow slightly
    // before the mouth opens, then relaxes toward the listening pose.
    const u = t + seed * 0.37;
    const phrase = 0.5 + 0.5 * Math.sin(4.1 * u + 0.32 * Math.sin(6 * u));
    const vowel = w * (0.5 + 0.5 * Math.sin(18 * u + 0.9 * Math.sin(7 * u))) * (0.38 + 0.62 * phrase);
    const smile = tense ? -0.48 * w : w * windowAt(t, 0.52, 1.3, 1.78, 2.65);
    const brow = tense ? -w * (0.55 + 0.45 * phrase) : phrase * w;
    turn('MJaw', zAxis, 0.12 * vowel);
    joint('MUpperLip').position.x += 0.0016 * vowel;
    joint('MMiddleEyebrow').position.x += 0.0023 * brow;
    for (const { direction, inner, outer, mouth, cheek } of sides) {
      inner.position.x += 0.0034 * brow;
      outer.position.x += (0.002 + direction * 0.0012) * phrase * w;
      mouth.position.x += 0.0039 * smile - 0.0013 * vowel;
      mouth.position.z += direction * (0.0028 * smile - 0.0016 * vowel);
      cheek.position.x += 0.0024 * smile;
    }
  }
  return { look, move, speak };
}
