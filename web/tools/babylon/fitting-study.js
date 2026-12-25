// Static orthographic turnarounds of the actual game primitives. These use
// their authored pigments before the simulation assigns a walker its outfit.
import {
  Camera,
  DirectionalLight,
  Engine,
  FreeCamera,
  HemisphericLight,
  Quaternion,
  Scene,
  Vector3,
} from '@babylonjs/core';
import { assetBytes } from '../../src/babylon/asset-streams.js';
import { decodeSkin, outfitMap, skinMesh } from '../../src/babylon/people.js';

const canvas = globalThis.document.querySelector('canvas');
const scene = new Scene(new Engine(canvas, true, { preserveDrawingBuffer: true }));
scene.useRightHandedSystem = true;
scene.clearColor.set(0.98, 0.98, 0.98, 1);
const camera = new FreeCamera('fitting', new Vector3(6, 0.9, 0), scene);
camera.setTarget(new Vector3(0, 0.9, 0));
camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
camera.orthoBottom = -(camera.orthoTop = 0.965);
camera.orthoLeft = -(camera.orthoRight = (camera.orthoTop * 16) / 9);
const sky = new HemisphericLight('fill', new Vector3(0, 1, 0), scene);
sky.intensity = 1.4;
sky.groundColor.set(0.43, 0.4, 0.37);
new DirectionalLight('key', new Vector3(-1, -0.92, -0.64), scene).intensity = 2.3;
new DirectionalLight('edge', new Vector3(0.6, -0.45, 0.74), scene).intensity = 1.25;
const map = await outfitMap(scene, 'outfits.jpg');
const actors = [];
for (const name of ['resident', 'runner', 'commuter']) {
  const skin = decodeSkin(await assetBytes(name + '.glb.gz', true));
  const mesh = skinMesh(scene, { ...skin, map }, name);
  mesh.position.z = 1.12 * (1 - actors.length);
  for (const sign of [-1, 1]) {
    const shoulder = sign < 0 ? 7 : 12;
    mesh.skeleton.bones[shoulder].setRotationQuaternion(Quaternion.FromEulerAngles(-sign * 0.25, 0, -0.05));
    mesh.skeleton.bones[shoulder + 1].setRotationQuaternion(Quaternion.FromEulerAngles(0, 0, 0.07));
  }
  actors.push(mesh);
}
await scene.whenReadyAsync();
globalThis.turn = (angle) => {
  for (const mesh of actors) mesh.rotation.y = angle;
  scene.render();
  return canvas.toDataURL('image/jpeg', 0.97).split(',')[1];
};
