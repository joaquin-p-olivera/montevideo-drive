import { Vector3 as V, Quaternion as Q } from '@babylonjs/core';
export function acting(model, cycle) {
  const joints = new Map(model.transformNodes.map((n) => [n.name, n]));
  const tracks = Object.entries(cycle.tracks)
    .filter(([name]) => joints.has(name))
    .map(([name, keys]) => [joints.get(name), keys]);
  const rotate = (name, axis, angle) => {
    const q = joints.get('Bip01 ' + name).rotationQuaternion;
    q.multiplyInPlace(Q.RotationAxis(axis, angle));
  };
  return (p, distance) => {
    if (p.run > 0) {
      for (const [n, keys] of tracks) {
        const f = ((distance / cycle.stride) % 1) * (keys.length - 1);
        const i = Math.floor(f),
          a = keys[i],
          b = keys[i + 1];
        const q = Q.Slerp(Q.FromArray(a), Q.FromArray(b), f - i);
        Q.SlerpToRef(n.rotationQuaternion, q, p.run, n.rotationQuaternion);
        if (n.name === 'Bip01 Pelvis') {
          const pos = V.Lerp(V.FromArray(a, 4), V.FromArray(b, 4), f - i);
          V.LerpToRef(n.position, pos, p.run, n.position);
        }
      }
    }
    const yaw = Math.max(-1.26, Math.min(1.26, p.turn));
    for (const [name, weight] of [
      ['Spine2', 0.25],
      ['Neck', 0.28],
      ['Head', 0.47],
    ])
      rotate(name, V.Right(), yaw * weight);
    rotate('Spine1', V.Forward(), p.lean - 0.16 * p.startle);
    rotate('Head', V.Forward(), 0.21 * p.startle);
    for (const s of ['L', 'R']) {
      rotate(s + ' Clavicle', V.Forward(), 0.15 * p.startle);
      rotate(s + ' Forearm', V.Forward(), -0.32 * p.startle);
    }
  };
}
