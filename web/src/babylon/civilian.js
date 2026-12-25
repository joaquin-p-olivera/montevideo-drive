// This optional entry imports the glTF 2.0 loader only for the cast trial.
import '@babylonjs/loaders/glTF/2.0/glTFLoader.js';
import { LoadAssetContainerAsync, Mesh, Quaternion, Vector3 } from '@babylonjs/core';

export const strideMetres = 1.21404;
const cycle = (n) => n - Math.floor(n);

// Use the simulation clock for every track, including stopped frames and
// review cameras. Missing channels on either side blend back to bind pose.
function mixer(groups) {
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
      const a = sample(track, name, phase);
      if (!mix) dst.copyFrom(a);
      else {
        const b = sample(track, other, fraction);
        if (track.property === 'rotationQuaternion') Quaternion.SlerpToRef(a, b, mix, dst);
        else Vector3.LerpToRef(a, b, mix, dst);
      }
    }
  };
}

export async function loadCivilian(scene, url = './models/buceo/rocketbox/civilian.glb') {
  const assets = await LoadAssetContainerAsync(url, scene, {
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
  const anchor = new Mesh('Buceo commuter', scene);
  for (const node of assets.rootNodes) node.parent = anchor;
  for (const mesh of assets.meshes) mesh.receiveShadows = true;
  const pose = mixer(assets.animationGroups);
  pose('wait', 0);
  // The source faces +Z. The street simulation faces +X at heading zero.
  const root = assets.rootNodes[0];
  root.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), Math.PI / 2);
  const animate = locomotion(anchor, pose);
  function stats() {
    return {
      visible: anchor.isEnabled(),
      bones: rig.bones.length,
      triangles: assets.meshes.reduce((n, m) => n + m.getTotalIndices() / 3, 0),
    };
  }
  return {
    mesh: anchor,
    pose,
    animate,
    rig,
    assets,
    stats,
    camera: (mode) => (anchor.isEnabled() ? commuterCamera(anchor, mode) : null),
  };
}

// Keep motion tied to travel, including when GE stops a walker at a light.
// Pivots in the supplied clips are full-body turns in place. During travel
// the route already rotates the root, so don't add a second rotation.
export function locomotion(mesh, pose) {
  let previous = null,
    x,
    z,
    phase,
    standing,
    wait;
  return (time, idle, changed) => {
    const dt = time - previous;
    const distance = Math.hypot(mesh.position.x - x, mesh.position.z - z) / mesh.scaling.y;
    if (previous === null || changed || dt < 0 || dt > 0.5 || distance > 1.5) {
      phase = 0;
      standing = idle ? 1 : 0;
      wait = 0;
    } else if (dt > 0) {
      phase = cycle(phase + distance / strideMetres);
      wait = cycle(wait + (dt * 30) / 139);
      standing += Math.max(-dt * 6, Math.min(dt * 6, Number(idle) - standing));
    }
    pose('walk', phase, 'wait', wait, standing);
    previous = time;
    x = mesh.position.x;
    z = mesh.position.z;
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
