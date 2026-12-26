import { Quaternion, Vector3 } from '@babylonjs/core';
import { bindPose, contactDelta, fitSupport, scale, stride, support } from '../v2/motion.mjs';
import { calibrate, profile } from '../resident/gait.mjs';
import { hz } from './path.mjs';

export function actor(model, female, v3, id) {
  const root = model.meshes[0],
    size = female ? 1 : scale;
  root.scaling.setAll(size);
  const height = support(model.meshes.find((m) => m.skeleton && (!female || m.material.name === 'body')));
  const settings = female ? profile(true) : {};
  if (v3) {
    settings.transition = profile(true).transition;
    settings.swing = (speed) => Math.min(1, 0.68 + 0.2 * speed + 0.06 * Math.cos(id * 3));
  }
  const animate = bindPose(model.animationGroups, true, settings);
  const length = female ? 1.52939 : stride;
  const joints = ['Spine2', 'Neck', 'Head', 'LEye', 'REye'].map((name) =>
    model.transformNodes.find((n) => n.name === 'Bip01 ' + name)
  );
  const rest = joints.map((n) => n.rotationQuaternion.clone());
  const tracked = new Set(
    model.animationGroups.flatMap((g) =>
      g.targetedAnimations
        .filter((t) => t.animation.targetProperty === 'rotationQuaternion')
        .map((t) => t.target)
    )
  );
  function pose(state) {
    animate({ scale: 1, phase: 0, stride: length, ...state });
    if (!v3) return;
    const t = state.seconds;
    const glance = (dt) =>
      0.34 * Math.sin((t + dt) * 1.24 + id) * Math.pow(0.5 + 0.5 * Math.cos((t + dt) * 1.86 + id), 3);
    const lead = state.anticipation;
    const angles = [
      0.16 * lead + 0.023 * Math.sin(t * 1.9 + id),
      0.23 * lead + 0.26 * glance(0),
      0.31 * lead + 0.65 * glance(0),
      0.16 * lead + 0.44 * glance(0.15),
      0.16 * lead + 0.44 * glance(0.15),
    ];
    for (const [i, n] of joints.entries()) {
      const q = n.rotationQuaternion;
      if (!tracked.has(n)) q.copyFrom(rest[i]);
      // Local X follows the spine. Rotate eyes about their parent's vertical.
      const turn = Quaternion.RotationAxis(Vector3.Right(), angles[i]);
      if (i >= 3) turn.multiplyToRef(q, q);
      else q.multiplyInPlace(turn);
    }
  }
  function place(state, dx, dz) {
    root.rotation.y = Math.PI / 2 + state.yaw;
    root.position.set(state.x + dx, -height() * size, state.z + dz);
  }
  function points(state) {
    pose(state);
    const shoes = [],
      floor = height(shoes);
    const c = Math.cos(state.yaw) * size,
      s = Math.sin(state.yaw) * size;
    return shoes.map(([x, y, z]) => [state.x + x * c + z * s, (y - floor) * size, state.z + z * c - x * s]);
  }
  const rig = { pose: animate, height };
  function reference() {
    if (female) return calibrate(rig, 1, 0.65).at;
    const fit = fitSupport(rig, 1, 0.65);
    return (d) => [fit(d), 0];
  }
  function sweep(state, dz) {
    let width = 0;
    for (const mesh of model.meshes.filter((m) => m.skeleton)) {
      const p = mesh.getPositionData(true);
      for (let i = 0; i < p.length; i += 3)
        width = Math.max(
          width,
          Math.abs(dz - size * (p[i] * Math.cos(state.yaw) + p[i + 2] * Math.sin(state.yaw)))
        );
    }
    return width;
  }
  return { pose, place, points, reference, sweep, length };
}

// Integrate the residual velocity of vertices in contact in world space.
// Remove slow drift, retaining the short corrections within each stance.
export function bake(actor, path, v3) {
  const base = v3 ? null : actor.reference();
  let prev;
  const deltas = [],
    curve = [];
  for (const state of path) {
    const pts = actor.points(state);
    const step = [0, 2].map((k) => (prev ? contactDelta(prev, pts, k) : 0));
    deltas.push(step);
    prev = pts;
    if (v3) curve.push(step.map((d, k) => (curve.at(-1)?.[k] ?? 0) - d));
    else {
      const [x, z] = base(state.travel),
        c = Math.cos(state.yaw),
        s = Math.sin(state.yaw);
      curve.push([x * c + z * s, z * c - x * s]);
    }
  }
  const result = v3
    ? curve.map((p, i) => {
        const offset = p.map((v, k) => {
          let total = 0,
            count = 0;
          for (let j = Math.max(0, i - hz); j <= Math.min(curve.length - 1, i + hz); j++) {
            const weight = 1 + Math.cos((Math.PI * (j - i)) / hz);
            total += weight * curve[j][k];
            count += weight;
          }
          return v - total / count;
        });
        const radius = Math.max(1, Math.hypot(...offset) / 0.099);
        return offset.map((d) => d / radius);
      })
    : curve;
  const errors = deltas
    .slice(1)
    .map((step, i) => 1000 * Math.hypot(...step.map((d, k) => d + result[i + 1][k] - result[i][k])));
  return {
    offsets: result,
    mean: errors.reduce((a, b) => a + b) / errors.length,
    peak: Math.max(...errors),
    radius: Math.max(...result.map((p) => Math.hypot(...p))),
  };
}
// Ease the last two strides toward the passing pose of each clip. This
// changes the animation clock only, never the stopping point or time.
export function prepareStop(path, female) {
  const length = female ? 1.52939 : stride;
  const end = path.at(-1).travel;
  const target = female ? 0.66 : 0.15;
  const diff = target - end / length;
  const correction = (diff - Math.round(diff)) * 2 * Math.PI;
  return path.map((state) => {
    const u = Math.max(0, Math.min(1, 1 - (end - state.travel - 0.36) / (2 * length)));
    return { ...state, phase: correction * u * u * (3 - 2 * u) };
  });
}
