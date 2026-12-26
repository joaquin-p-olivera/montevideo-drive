/* global document, window, location, URLSearchParams */
import { Vector3 } from '@babylonjs/core';
import { street } from '../life/street.mjs';
import { vehicles } from '../reactions/vehicles.mjs';
import { loadCivilian } from '../../../web/src/babylon/civilian.js';
import { setup } from './scene.mjs';

const shot = new URLSearchParams(location.search).get('shot') || 'group';
const group = shot === 'group';
const tick = setup(shot);
const { scene, camera, box, shadows } = await street(document.querySelector('canvas'));
for (let i = -8; i <= 6; i++) {
  const x = 4.4 * i;
  box(null, x, 3.6, 15.55, 4.39, 7.2, 0.55, ['#a49782', '#79918c', '#a87564', '#beb697'][Math.abs(i) % 4]);
  for (const y of [1.56, 4.85]) {
    for (const d of [-1, 1]) {
      box(null, x + d, y, 15.23, 1.78, 2.24, 0.17, '#435966');
      box(null, x + d, y, 15.1, 0.06, 2.25, 0.15, '#d3cfc6');
    }
    box(null, x, y - 1.12, 15.08, 4.25, 0.11, 0.35, '#cfc4ab');
  }
  box(null, x, 3.07, 14.92, 4.3, 0.21, 0.84, '#364854');
}
for (let j = 0; j < 10; j++) box(null, -31, 4, j * 4 - 8, 2, 8, 3.99, j % 2 ? '#a27563' : '#847e73');
for (let i = -14; i <= 14; i++) box(null, i * 2, 0.01, 11.95, 0.013, 0.01, 6, '#706858');
for (const mesh of scene.meshes) mesh.receiveShadows = true;
const drive = await vehicles(scene, box, shadows);
const rigs = [];
for (let i = 0; i < (group ? 8 : 1); i++) {
  const female = group ? i % 2 === 0 : shot !== 'run';
  const rig = await loadCivilian(
    scene,
    female ? 'resident' : 'commuter',
    female ? '/resident.glb' : '/civilian.glb'
  );
  rigs.push(rig);
  for (const mesh of rig.mesh.getChildMeshes()) shadows.addShadowCaster(mesh);
}
camera.fov = group ? 0.79 : 0.66;
function draw(i) {
  const { car, walkers } = tick(i);
  drive({ car, bus: 60, door: 0, brake: shot === 'back' && i >= 44 && i < 63 }, 0);
  for (const [id, { p, x, z, yaw, reaction }] of walkers.entries()) {
    const rig = rigs[id];
    rig.mesh.position.set(x, 0.018, z);
    rig.mesh.rotation.y = yaw;
    rig.mesh.scaling.setAll(p.scale);
    rig.animate(i / 20, reaction.stopped, i === 0, p, reaction);
  }
  const { x, z } = walkers[0];
  const t = i / 20;
  camera.setTarget(
    group ? new Vector3(3.7, 0.88, 4.85 + 1.5 * Math.sin(t * 0.628 - 1.5)) : new Vector3(x - 0.48, 0.94, z)
  );
  camera.setPosition(
    group ? new Vector3(13 + 1.3 * Math.cos(t * 0.24), 4.5, 1.3) : new Vector3(x + 4.35, 1.84, z + 1.87)
  );
  scene.render();
}
draw(0);
await scene.whenReadyAsync();
window.sample = (i) => {
  draw(i);
  return scene.getEngine().getRenderingCanvas().toDataURL('image/jpeg', 0.94).split(',')[1];
};
