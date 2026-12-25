// Isolate the body rigs under the same lights. The studio camera tracks a
// straight treadmill path so neither actor moves out of frame.
import {
  Engine,
  Scene,
  FreeCamera,
  Camera,
  DirectionalLight,
  HemisphericLight,
  Vector3,
} from '@babylonjs/core';
import { assetBytes } from '../../src/babylon/asset-streams.js';
import { decodeSkin, outfitMap, nearWalkers } from '../../src/babylon/people.js';
import { loadCivilian, strideMetres } from '../../src/babylon/civilian.js';

const canvas = globalThis.document.querySelector('canvas');
const scene = new Scene(new Engine(canvas, true, { preserveDrawingBuffer: true }));
scene.useRightHandedSystem = true;
scene.clearColor.set(0.2, 0.22, 0.24, 1);
const camera = new FreeCamera('rig', new Vector3(0, 1, 5), scene);
camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
camera.minZ = 0.01;
const sky = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
sky.intensity = 1.4;
sky.groundColor.set(0.42, 0.4, 0.37);
new DirectionalLight('key', new Vector3(-0.68, -0.82, -1), scene).intensity = 2.3;
new DirectionalLight('rim', new Vector3(0.9, -0.44, 0.8), scene).intensity = 1.1;
const commuter = decodeSkin(await assetBytes('commuter.glb.gz', true));
commuter.map = await outfitMap(scene, 'outfits.jpg');
const select = nearWalkers(scene, { commuter, resident: commuter });
const old = scene.getMeshByName('Buceo commuter');
const actor = await loadCivilian(scene, 'commuter', 'civilian.glb');
const torso = new Float32Array(16),
  feet = new Float32Array(32);
torso[0] = 1;
const people = {
  torso: { instanceMatrix: { array: torso } },
  feet: { instanceMatrix: { array: feet } },
  people: [{ scale: 1 }],
};
const ease = (x) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};
await scene.whenReadyAsync();
globalThis.frame = (time) => {
  const zoom = ease((time - 1.3) / 1.1) - ease((time - 8.15) / 1.2);
  const half = 0.36 + 0.72 * zoom;
  const height = 1.53 - 0.59 * zoom;
  camera.position.set(0, height, 6);
  camera.setTarget(new Vector3(0, height, 0));
  camera.orthoLeft = -(camera.orthoRight = (half * 16) / 9);
  camera.orthoTop = -(camera.orthoBottom = -half);
  const t = Math.max(0, time - 2.4);
  const travel = (t * strideMetres) / 1.2;
  const yaw = -Math.PI / 2 + Math.PI * (ease(t / 2.6) + ease((t - 2.9) / 2.9));
  // Reproduce the compressed foot matrices from pedestrians.js at this speed.
  for (const [i, side] of [
    [0, 1],
    [16, -1],
  ]) {
    feet[i + 12] = 0.283 * side * Math.sin(travel * 5.2);
    feet[i + 13] = 15.073 + (t ? 0.123 * Math.max(0, side * Math.cos(travel * 5.2)) ** 2 : 0);
  }
  select([{ id: 0, i: 0, d: 1 }], people, time, 2, new Set());
  actor.mesh.position.set(travel, 0, 0);
  actor.animate(time, !t, time === 0);
  old.position.set(-half * 0.89, 0, 0);
  actor.mesh.position.set(half * 0.89, 0, 0);
  old.rotation.y = actor.mesh.rotation.y = yaw;
  scene.render();
  return canvas.toDataURL('image/jpeg', 0.96).split(',')[1];
};
