import { activeRagdoll } from './active-ragdoll.js';
import { balancePose } from './balance-pose.js';
import { bodyRig, fallController } from './fall.js';
import '@babylonjs/loaders/glTF/2.0/glTFLoader.js';
import { LoadAssetContainerAsync, Mesh, Quaternion, Vector3 } from '@babylonjs/core';

import { strideController } from './stride.js';
import { expression } from './expression.js';
import { catalog, pairIndex, dress } from './cast.js';
import { gaitDistance } from '../walk-cycle.mjs';
import running from './running.json' with { type: 'json' };

export const strideMetres = 1.21404;
const cycle = (n) => n - Math.floor(n);

// Use the simulation clock for every track, including stopped frames and
// review cameras. Missing channels on either side blend back to bind pose.
function mixer(groups, resident) {
  const tracks = new Map();
  for (const group of groups) {
    for (const { animation, target } of group.targetedAnimations) {
      const property = animation.targetProperty;
      const key = target.uniqueId + ':' + property;
      if (!tracks.has(key))
        tracks.set(key, {
          node: target,
          property,
          rest: target[property].clone(),
          gaze: /^Bip01 [RL]Eye$/.test(target.name),
          lid: target.name.includes('EyeBlink'),
          clips: {},
        });
      tracks.get(key).clips[group.name] = { animation, end: group.to };
    }
  }
  const channels = [...tracks.values()];
  function sample(track, name, phase) {
    const curve = track.clips[name];
    return curve ? curve.animation.evaluate(phase * curve.end) : track.rest;
  }
  return (name, phase, other = name, fraction = phase, mix = 0) => {
    for (const track of channels) {
      const dst = track.node[track.property];
      // Keep the eyes independent of the step rate. Reuse only the native
      // eyelid and eye channels from the pivots. Both end at neutral.
      let a;
      if (name === 'walk' && other === 'wait' && (track.gaze || track.lid)) {
        const frame = fraction * 139;
        if (resident) a = track.lid ? sample(track, 'wait', fraction) : sample(track, 'walk', phase);
        else if (track.lid) a = sample(track, 'left', Math.min(1, frame / 70));
        else if (frame < 65) a = sample(track, 'right', frame / 65);
        else a = sample(track, 'left', Math.max(0, (frame - 69) / 70));
      } else a = sample(track, name, phase);
      if (!mix) dst.copyFrom(a);
      else {
        const b = sample(track, other, fraction);
        if (track.property === 'rotationQuaternion') Quaternion.SlerpToRef(a, b, mix, dst);
        else Vector3.LerpToRef(a, b, mix, dst);
      }
    }
  };
}

export async function loadCivilian(scene, key = 'commuter', source, look) {
  if (!source && !look) {
    const index = pairIndex(new URLSearchParams(globalThis.location?.search).get('reparto'), key);
    if (index !== null) look = await (await catalog(scene))(index);
  }
  if (look) source = new Uint8Array(look.pack.data);
  const fit = look ? look.entry.height / look.entry.bind : 1;
  const resident = look ? look.entry.key.startsWith('f') : key === 'resident';
  const url = source ?? './models/buceo/rocketbox/' + (resident ? 'resident.glb' : 'civilian.glb');
  const assets = await LoadAssetContainerAsync(url, scene, {
    pluginExtension: '.glb',
    pluginOptions: { gltf: { animationStartMode: 0 } },
  });
  const rig = assets.skeletons[0];
  if (
    !rig ||
    !['walk', 'wait', 'left', 'right'].every((name) => assets.animationGroups.some((g) => g.name === name))
  ) {
    assets.dispose();
    throw Error('Civilian rig or motion missing');
  }
  assets.addAllToScene();
  const anchor = new Mesh('Buceo ' + key, scene);
  for (const node of assets.rootNodes) node.parent = anchor;
  for (const mesh of assets.meshes) mesh.receiveShadows = true;
  const pose = mixer(assets.animationGroups, resident);
  pose('wait', 0);
  // The source faces +Z. The street simulation faces +X at heading zero.
  const root = assets.rootNodes[0];
  root.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), Math.PI / 2);
  root.scaling.scaleInPlace(fit);
  const walkStride = resident ? 1.45652 : strideMetres;
  const walk = locomotion(anchor, pose, fit * walkStride, resident ? 134 : 139);
  // Only add to channels that the locomotion mixer restores on every sample.
  const joints = new Map(
    assets.animationGroups.flatMap((g) =>
      g.targetedAnimations
        .filter((t) => t.animation.targetProperty === 'rotationQuaternion')
        .map((t) => [t.target.name, t.target])
    )
  );
  const twist = (name, axis, amount) => {
    const q = joints.get('Bip01 ' + name)?.rotationQuaternion;
    if (q && amount) q.multiplyInPlace(Quaternion.RotationAxis(axis, amount));
  };
  const sprint = Object.entries(running.tracks).filter(([name]) => joints.has(name));
  const rotation = new Quaternion(),
    position = new Vector3();
  function run(walker, weight = walker.run, walkPhase) {
    // The commuter walk leads with the opposite foot to the shared run.
    const phase =
      walkPhase === undefined
        ? cycle(walker.travel / (anchor.scaling.y * running.stride * fit))
        : cycle(walkPhase + (resident ? 0 : 0.5));
    for (const [name, keys] of sprint) {
      const node = joints.get(name),
        f = phase * (keys.length - 1),
        i = Math.floor(f);
      const a = keys[i],
        b = keys[i + 1],
        q = node.rotationQuaternion;
      Quaternion.SlerpToRef(Quaternion.FromArray(a), Quaternion.FromArray(b), f - i, rotation);
      Quaternion.SlerpToRef(q, rotation, weight, q);
      if (name === 'Bip01 Pelvis') {
        Vector3.LerpToRef(Vector3.FromArray(a, 4), Vector3.FromArray(b, 4), f - i, position);
        Vector3.LerpToRef(node.position, position, weight, node.position);
      }
    }
  }
  const face = look ? expression(assets, look.entry) : null;
  let previousWalker;
  function animate(time, idle, changed, walker, reaction, stride) {
    const motion = walk(
      time,
      idle,
      changed || (walker && walker !== previousWalker),
      stride?.travel ?? (walker && gaitDistance(walker)),
      stride?.standing
    );
    if (stride) stride.phase = motion.phase;
    if (stride?.run ?? walker?.run)
      run(walker, stride?.run, walker.walkSpeed !== undefined ? stride?.phase : undefined);
    // The playable walker can leave the ground. Blend into the suspended
    // part of the run clip without advancing the planted-foot odometer.
    if (walker?.flight) run(walker, walker.flight, walker.flightPhase ?? 5 / 23);
    face?.move(time, motion.phase, motion.standing, stride?.run ?? walker?.run ?? 0, reaction);
    previousWalker = walker;
    if (!reaction) return;
    const { turn, lean, startle } = reaction;
    twist('Spine2', Vector3.Right(), 0.25 * turn);
    twist('Neck', Vector3.Right(), 0.28 * turn);
    twist('Head', Vector3.Right(), 0.47 * turn);
    twist('Spine1', Vector3.Forward(), lean - 0.16 * startle);
    twist('Head', Vector3.Forward(), 0.21 * startle);
    for (const side of ['L', 'R']) {
      twist(side + ' Clavicle', Vector3.Forward(), 0.15 * startle);
      twist(side + ' Forearm', Vector3.Forward(), -0.32 * startle);
    }
  }
  function stats() {
    return {
      visible: anchor.isEnabled(),
      bones: rig.bones.length,
      triangles: assets.meshes.reduce((n, m) => n + m.getTotalIndices() / 3, 0),
    };
  }
  const person = {
    runRatio: walkStride / running.stride,
    motionKey: resident ? 'resident' : 'commuter',
    face,
    mesh: anchor,
    pose,
    animate,
    rig,
    assets,
    stats,
    camera: (mode) => (anchor.isEnabled() ? commuterCamera(anchor, mode) : null),
  };
  const actor = look ? dress(scene, person, look) : person;
  actor.move = strideController(actor);
  const body = bodyRig(actor);
  actor.fall = fallController(actor, body);
  actor.motors = (event) => activeRagdoll(actor, body, event);
  actor.balance = (event, ground, player, motor) =>
    balancePose(actor, motor ? { nodes: body.nodes, rotate: motor.rotate } : body, event, ground, player);
  return actor;
}

// Keep motion tied to travel, including when GE stops a walker at a light.
// Pivots in the supplied clips are full-body turns in place. During travel
// the route already rotates the root, so don't add a second rotation.
export function locomotion(mesh, pose, stride = strideMetres, frames = 139) {
  let previous = null,
    x,
    z,
    phase,
    standing,
    wait;
  const motion = {};
  return (time, idle, changed, travel, stance) => {
    const dt = time - previous;
    const distance = Math.hypot(mesh.position.x - x, mesh.position.z - z) / mesh.scaling.y;
    if (previous === null || changed || dt < 0 || dt > 0.5 || distance > 1.5) {
      phase = 0;
      standing = idle ? 1 : 0;
      wait = 0;
    } else if (dt > 0) {
      phase = cycle(phase + distance / stride);
      wait = cycle(wait + (dt * 30) / frames);
      standing += Math.max(-dt * 6, Math.min(dt * 6, Number(idle) - standing));
    }
    // The inspection camera can reassign this slot every frame. The odometer
    // belongs to the walker and survives both culling and camera swaps.
    if (Number.isFinite(travel)) phase = cycle(travel / (mesh.scaling.y * stride));
    if (stance !== undefined) standing = stance;
    pose('walk', phase, 'wait', wait, standing);
    motion.standing = standing;
    motion.phase = phase;
    previous = time;
    x = mesh.position.x;
    z = mesh.position.z;
    return motion;
  };
}

// Inspect a live actor without moving the player, changing the route or
// saving a temporary camera location in the user's game.
export function commuterCamera(mesh, mode) {
  const { x, y, z } = mesh.position;
  const scale = mesh.scaling.y;
  const dx = Math.cos(mesh.rotation.y),
    dz = -Math.sin(mesh.rotation.y);
  const close = mode === 2;
  const forward = close ? 1.24 : 2.2,
    side = close ? 0 : 1.05;
  return {
    eye: [x + forward * dx + side * dz, y + (close ? 1.61 * scale : 1.3), z + forward * dz - side * dx],
    aim: [x, y + (close ? 1.35 : 0.88) * scale, z],
    fov: Math.PI / 3,
  };
}
