/* global document, window, location, URLSearchParams */
import { Vector3 as V } from '@babylonjs/core';
import { street } from '../life/street.mjs';
import { loadCivilian } from '../../../web/src/babylon/civilian.js';
import { nearWalkers } from '../../../web/src/babylon/people.js';
import { Pedestrians } from '../../../web/src/pedestrians.js';

const shot = new URLSearchParams(location.search).get('shot') || 'group';
const group = shot === 'group';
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
function ease(t, a, b) {
  const f = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return f * f * (3 - 2 * f);
}
async function couple(x, z, wait, round, dir) {
  const commuter = await loadCivilian(scene, 'commuter', '/civilian.glb');
  const resident = await loadCivilian(scene, 'resident', '/resident.glb');
  for (const r of [commuter, resident]) for (const m of r.mesh.getChildMeshes()) shadows.addShadowCaster(m);
  const render = nearWalkers(
    scene,
    group && round ? { commuter: resident, resident: commuter } : { commuter, resident }
  );
  const camera = { position: { x: -116, y: 15, z: -188 } };
  const crowd = new Pedestrians(
    [
      [
        [-166, 188 - z, 15],
        [-66, 188 - z, 15],
      ],
    ],
    14,
    { cars: [] }
  );
  crowd.people = crowd.people.slice(-2);
  for (const [i, p] of crowd.people.entries())
    Object.assign(p, {
      s: 50 + x - dir * wait,
      scale: i ? 1.02 : 1,
      dir,
      restAt: wait,
      pace: 1.27,
      meetings: round ? 0 : 1,
    });
  const selected = [
    { i: 0, id: 0, d: 1 },
    { i: 1, id: 1, d: 1 },
  ];
  let tick = 0;
  return (i) => {
    while (tick <= 3 * i) {
      crowd.update(tick ? 1 / 60 : 0, tick / 60, camera);
      tick++;
    }
    for (const target of selected) target.idle = crowd.people[target.i].pause > 0;
    render(selected, crowd, i / 20, 2, new Set());
  };
}
const actors = group
  ? [await couple(-3.45, 1.37, 1.35, false, -1), await couple(3.45, 1.39, 18.55, true, -1)]
  : [await couple(-3.1, 1.35, 0, shot === 'mate', 1)];
if (group) {
  for (const [z, x, dir] of [
    [-0.22, -10, 1],
    [10, 17, -1],
    [12, -23, 1],
    [13, 30, -1],
  ]) {
    const key = dir > 0 ? 'resident' : 'commuter';
    const r = await loadCivilian(scene, key, dir > 0 ? '/resident.glb' : '/civilian.glb');
    actors.push((i) => {
      const travel = (i / 20) * 1.22;
      r.mesh.position.set(x + dir * travel, 0, z);
      r.mesh.rotation.y = dir > 0 ? 0 : Math.PI;
      r.animate(i / 20, false, i === 0, { travel });
    });
  }
}
camera.fov = 0.61;
function draw(i) {
  const t = i / 20;
  for (const render of actors) render(i);
  if (group) {
    const shift = ease(t, 10, 16);
    const wide = 1 - ease(t, 0, 4) + ease(t, 8, 12) - ease(t, 14, 18) + ease(t, 26, 30);
    const x = -3.45 + 6.9 * shift;
    camera.setTarget(new V(x, 1.21 - 0.32 * wide, 1.38));
    camera.setPosition(
      new V(
        x + 2.82 + 3.2 * wide,
        1.53 + 1.2 * wide,
        1.38 + Math.sin(0.51 * t) * 0.68 - 1.6 * wide + 6.4 * ease(t, 8, 11.4) * (1 - ease(t, 13, 17))
      )
    );
  } else {
    const close = shot === 'mate' ? ease(t, 0.5, 2) - ease(t, 11.7, 13) : 0.35;
    camera.setTarget(new V(-3.1, 1.13 + 0.19 * close, 1.35));
    camera.setPosition(new V(-0.23 - close * 1.1, 1.54 + 0.16 * close, 1.35 + 0.45 * Math.cos(t * 0.47)));
  }
  scene.render();
}
draw(0);
await scene.whenReadyAsync();
window.sample = (i) => {
  draw(i);
  return scene.getEngine().getRenderingCanvas().toDataURL('image/jpeg', 0.95).split(',')[1];
};
