// Render both skins from the same live pose. This isolated studio runs
// outside the game and uses no physics, world streaming or post effects.
import {
  Engine,
  Scene,
  FreeCamera,
  Vector3,
  Color3,
  HemisphericLight,
  DirectionalLight,
  MeshBuilder,
  StandardMaterial,
  Camera,
} from '@babylonjs/core';
import { createAvatar } from '../../src/foot-avatar.mjs';
import { syncAvatar } from '../../src/babylon/explore.js';
import { assetBytes } from '../../src/babylon/asset-streams.js';
import { decodeSkin, outfitMap } from '../../src/babylon/people.js';

const canvas = globalThis.document.querySelector('canvas');
const scene = new Scene(new Engine(canvas, true, { preserveDrawingBuffer: true }));
scene.useRightHandedSystem = true;
scene.clearColor.set(0.15, 0.19, 0.22, 1);
const camera = new FreeCamera('portrait', new Vector3(6, 1.48, 0), scene);
camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
camera.minZ = 0.05;
const key = new DirectionalLight('key', new Vector3(-1, -0.84, -0.49), scene);
key.intensity = 2.1;
const fill = new HemisphericLight('fill', new Vector3(0.15, 1, 0.25), scene);
fill.intensity = 1.22;
fill.groundColor.set(0.37, 0.33, 0.32);
const rim = new DirectionalLight('rim', new Vector3(0.9, -0.49, 0.64), scene);
rim.intensity = 0.8;
const ground = MeshBuilder.CreateGround('ground', { width: 60, height: 60 }, scene);
ground.material = new StandardMaterial('floor', scene);
ground.material.diffuseColor = new Color3(0.21, 0.26, 0.29);
ground.material.specularColor = Color3.Black();
const skin = decodeSkin(await assetBytes('runner.glb.gz', true));
skin.map = await outfitMap(scene, 'outfits.jpg');
const prior =
  globalThis.location.search === '?prior' ? decodeSkin(await assetBytes('prior.glb.gz', true)) : null;
const avatar = createAvatar();
const sync = [syncAvatar(scene, avatar.mesh, null, prior), syncAvatar(scene, avatar.mesh, null, skin)];
const ease = (x) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
function pose(time, dt) {
  const zoom = ease((time - 0.65) / 0.85);
  const yaw = ease((time - 1.1) / 1.35) * 1.36 + ease((time - 3.4) / 1.95) * 1.85;
  const speed =
    ease((time - 1.3) / 0.6) * 1.55 + ease((time - 2.7) / 0.6) * 3.55 - ease((time - 4.5) / 0.65) * 5.1;
  const half = 0.46 + 0.676 * zoom;
  const center = 1.55 - 0.57 * zoom;
  camera.position.set(6, center + 0.52, 0);
  camera.setTarget(new Vector3(0, center, 0));
  camera.orthoLeft = -(camera.orthoRight = (half * 16) / 9);
  camera.orthoBottom = -(camera.orthoTop = half);
  avatar.update(
    { speed, heading: yaw, grounded: true, verticalSpeed: 0, pos: { x: -116, y: 188, z: 15 } },
    dt
  );
  for (let i = 0; i < 2; i++) {
    // Babylon's right-handed camera at +X looks along -X, screen right is -Z.
    avatar.mesh.position.z = -188 + ((1 - 2 * i) * half * 8) / 9;
    sync[i](dt);
  }
}
pose(0, 0);
await scene.whenReadyAsync();
globalThis.takePose = (frame) => {
  pose(frame / 24, 1 / 24);
  scene.render();
  return canvas.toDataURL('image/jpeg', 0.95).split(',')[1];
};
