import { pedestrianHeight, pedestrianClip, walkPhase } from '../../../web/src/walk-cycle.mjs';
import { Quaternion, Vector3 } from '@babylonjs/core';

export const scale = pedestrianHeight / 1.8095901;
export const stride = 1.21404 * scale;
const cycle = (x) => x - Math.floor(x);
const smooth = (x) => x * x * (3 - 2 * x);

// Deterministic comparison route. The simulation still owns displacement and yaw.
export function route(seconds, speed, waiting) {
  const t = seconds - waiting;
  const duration = 0.6 / speed;
  const u = Math.max(0, Math.min(1, t / duration));
  return {
    seconds,
    travel: 0.3 * u * u + Math.max(0, t - duration) * speed,
    blend: smooth(u),
    scale: 1,
    phase: 0,
  };
}

export function bindPose(groups, full, profile = {}) {
  const tracks = new Map();
  for (const group of groups) {
    group.stop();
    for (const { animation, target } of group.targetedAnimations) {
      const property = animation.targetProperty;
      const key = target.uniqueId + ':' + property;
      if (!tracks.has(key)) tracks.set(key, { target, property, rest: target[property].clone(), clips: {} });
      tracks.get(key).clips[group.name] = { animation, end: group.to };
    }
  }
  function evaluate(track, name, phase) {
    const curve = track.clips[name];
    return curve ? curve.animation.evaluate(phase * curve.end) : track.rest;
  }
  return (person) => {
    const { seconds, blend, travel } = person;
    const step = cycle(walkPhase(person, person.stride ?? profile.stride ?? stride) / (2 * Math.PI));
    const look = cycle((seconds * 30) / (profile.waitFrames ?? 139));
    const legacy = pedestrianClip(travel, person.scale, blend === 0 ? seconds : null, true);
    for (const track of tracks.values()) {
      const dst = track.target[track.property];
      if (!full) {
        const curve = track.clips[legacy.name];
        dst.copyFrom(
          curve.animation.evaluate((legacy.seconds * curve.animation.framePerSecond) % (curve.end + 1e-6))
        );
        continue;
      }
      const waiting = evaluate(track, 'wait', look);
      if (!blend) {
        dst.copyFrom(waiting);
        continue;
      }
      // Blink and scan on a wall clock. Only the eye channels of the pivots
      // are used; playing their pelvis would also rotate the route heading.
      let moving = evaluate(track, 'walk', step);
      if (profile.swing && / UpperArm$/.test(track.target.name) && track.property === 'rotationQuaternion') {
        moving = Quaternion.Slerp(evaluate(track, 'wait', 0), moving, profile.swing(person.speed));
      }
      if (track.target.name.includes('EyeBlink')) moving = waiting;
      if (!profile.nativeEyes && /^Bip01 [RL]Eye$/.test(track.target.name)) {
        const frame = look * 139;
        moving =
          frame < 65
            ? evaluate(track, 'right', frame / 65)
            : evaluate(track, 'left', Math.max(0, frame - 69) / 70);
      }
      const mix = profile.transition?.(track.target.name, blend) ?? blend;
      if (track.property === 'rotationQuaternion') Quaternion.SlerpToRef(waiting, moving, mix, dst);
      else Vector3.LerpToRef(waiting, moving, mix, dst);
    }
  };
}

// Skin only the shoe region to place the lowest supporting vertex on the plane.
export function support(mesh) {
  const positions = mesh.getVerticesData('position');
  const joints = mesh.getVerticesData('matricesIndices');
  const weights = mesh.getVerticesData('matricesWeights');
  const shoes = [];
  for (let i = 0; i < positions.length / 3; i++) if (positions[3 * i + 1] < 0.14) shoes.push(i);
  if (!shoes.length) throw Error('Missing sole samples');
  return (samples) => {
    mesh.skeleton.prepare(true);
    const matrices = mesh.skeleton.getTransformMatrices(mesh);
    let min = Infinity;
    for (const i of shoes) {
      const x = positions[3 * i],
        y = positions[3 * i + 1],
        z = positions[3 * i + 2];
      let height = 0,
        forward = 0,
        lateral = 0;
      for (let k = 4 * i; k < 4 * i + 4; k++) {
        if (!weights[k]) continue;
        const o = 16 * joints[k];
        if (samples) {
          lateral -=
            weights[k] * (matrices[o] * x + matrices[o + 4] * y + matrices[o + 8] * z + matrices[o + 12]);
          forward +=
            weights[k] *
            (matrices[o + 2] * x + matrices[o + 6] * y + matrices[o + 10] * z + matrices[o + 14]);
        }
        height +=
          weights[k] * (matrices[o + 1] * x + matrices[o + 5] * y + matrices[o + 9] * z + matrices[o + 13]);
      }
      if (samples) samples.push([forward, height, lateral]);
      min = Math.min(min, height);
    }
    return min;
  };
}

// The native in-place clip removes linear travel, but the pelvis still
// accelerates within the stride. Integrate sole velocities in local space.
export function contactDelta(previous, current, axis = 0) {
  const delta = [];
  for (let i = 0; i < current.length; i++) {
    if (Math.max(current[i][1], previous[i][1]) < 0.004) delta.push(current[i][axis] - previous[i][axis]);
  }
  if (!delta.length) return 0;
  delta.sort((a, b) => a - b);
  return (delta[Math.floor(delta.length / 2)] + delta[Math.floor((delta.length - 1) / 2)]) / 2;
}

export function fitSupport(actor, speed, waiting) {
  // Tabulate once for this departure. The correction stays local to the
  // rendered body and is periodic after 30 cm. Seeking needs no history.
  const launch = 48,
    loop = 144,
    curve = [0];
  let previous;
  for (let i = 0; i <= launch + loop; i++) {
    const t = (0.6 / speed) * Math.min(1, i / launch) + (Math.max(0, i - launch) * stride) / (loop * speed);
    const state = route(waiting + t, speed, waiting);
    actor.pose(state);
    const samples = [];
    const floor = actor.height(samples);
    const world = samples.map(([x, y]) => [state.travel + x * scale, (y - floor) * scale]);
    if (previous) curve.push(curve[i - 1] - contactDelta(previous, world));
    previous = world;
  }
  const residual = curve.at(-1) - curve[launch];
  for (let i = 1; i <= loop; i++) curve[i + launch] -= (residual * i) / loop;
  return (travel) => {
    const f =
      travel < 0.3 ? launch * Math.sqrt(travel / 0.3) : launch + loop * cycle((travel - 0.3) / stride);
    const i = Math.floor(f);
    return curve[i] + (curve[i + 1] - curve[i]) * (f - i);
  };
}
