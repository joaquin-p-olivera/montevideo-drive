/* global fetch,Response,DecompressionStream,URLSearchParams,location,document,window,performance */
import { envelope } from './envelope.mjs';
import { street } from './street.mjs';
import { gestures, ramp } from './gestures.mjs';
import { Vector3 as V, SceneInstrumentation } from '@babylonjs/core';
import { actor, bake } from '../v3/movement.mjs';
import { scale } from '../v2/motion.mjs';
import people from '../population/people.json';
import pages from '../crowd/pages.json';
import { shared, load } from '../crowd/loader.mjs';
const q = new URLSearchParams(location.search);
const canvas = document.querySelector('canvas');
const { engine, scene, shadows, camera, props } = await street(canvas);
const shots = {
  group: ['Vida urbana', 30, [0, 1, 2, 3, 4, 5, 6, 7]],
  mate: ['Mate y termo', 7, [3]],
  phone: ['Mensaje en camino', 4, [0]],
  stop: ['Espera en la parada', 5, [2]],
  talk: ['Conversación', 7, [1, 4]],
  watch: ['La hora', 5, [5]],
  pair: ['Caminata en pareja', 5, [1, 4]],
  crossing: ['Antes de cruzar', 6, [7]],
  bags: ['Vuelta de las compras', 4, [6]],
};
const page = pages[0];
const materials = shared(scene, page);
const raw = await fetch('../life/upper.json.gz');
const bytes = await raw.arrayBuffer();
const clips = await (
  new Uint8Array(bytes)[0] === 31
    ? new Response(new Response(bytes).body.pipeThrough(new DecompressionStream('gzip')))
    : new Response(bytes)
).json();
const actors = [];
for (const [id, p] of people.entries()) {
  const { model, update } = await load(scene, page.actors[id], materials);
  const root = model.meshes[0];
  const female = p.key.startsWith('f');
  const person = actor(model, female, true, id);
  const ratio = p.height / p.bind / (female ? 1 : scale);
  root.scaling.scaleInPlace(ratio);
  const accessories = props(id, root);
  const layer = gestures(model, id, accessories, clips);
  for (const mesh of root.getChildMeshes()) shadows.addShadowCaster(mesh);
  const speed = [1.03, 1.21, 0, 0, 1.21, 0, 1.18, 1.15][id];
  const pace = speed / ratio;
  const path = Array.from({ length: 121 }, (_, i) => {
    const d = (person.length * i) / 120;
    return {
      seconds: d / (pace || 1),
      speed: pace,
      blend: 1,
      travel: d,
      x: d,
      z: 0,
      yaw: 0,
      anticipation: 0,
    };
  });
  const table = speed ? bake(person, path, true).offsets : null;
  function place(t, shot) {
    let x = [-5, -4.05, 1.16, -0.38, -2.68, 2.67, 6, 4.5][id];
    let z = [1.45, 0.55, -0.24, 0.04, -0.06, -0.15, 2.1, 0.05][id];
    let angle = [Math.PI / 2, 1.85, 0.34, -0.08, -1.34, -0.27, -Math.PI / 2, 0.07][id];
    const group = shot === 'group';
    let u = t;
    let move = 0,
      travel = 0;
    if (id === 3 && group) u = t + 1;
    if (id === 0 || id === 6) {
      u = group && id === 6 ? t - 7 : t;
      x = (id === 0 ? 1 : -1) * ((group ? -6.9 : -2.5) + speed * u);
      move = 1;
      travel = (u + 8) * pace;
    }
    if (id === 1 || id === 4) {
      const elapsed = shot === 'pair' ? t + 2.6 : group ? t - 20 : -1;
      const turn = ramp(elapsed, -0.92, 0.22);
      move = ramp(elapsed, 0, 0.62);
      angle += ((id === 1 ? Math.PI * 1.5 : -Math.PI / 2) - angle) * turn;
      const d = Math.max(0, elapsed);
      const distance = speed * (d < 0.62 ? (d * d) / 1.24 : d - 0.31);
      travel = distance / ratio;
      x -= distance;
      if (id === 4) {
        x -= 1.18 * ramp(elapsed, 0, 3);
        travel += (1.18 * ramp(elapsed, 0, 3)) / ratio;
      }
      z += (id === 1 ? 0.45 : -0.08) * turn;
      if (move === 1) angle += (id === 1 ? 0.18 : -0.2) * Math.sin(t * 1.8) * 0.22;
    }
    if (id === 7) {
      u = group ? Math.max(0, t - 8) : t;
      move = ramp(u, 4.15, 4.75);
      const d = Math.max(0, u - 4.15);
      travel = pace * (d < 0.6 ? (d * d) / 1.2 : d - 0.3);
      z += travel * ratio;
      angle *= 1 - move;
    }
    const state = {
      seconds: t + id * 0.44,
      travel,
      speed: pace,
      blend: move,
      x: 0,
      z: 0,
      yaw: angle - Math.PI / 2,
      anticipation: 0,
    };
    person.pose(state);
    const f = 120 * ((travel / person.length) % 1),
      i = Math.floor(f);
    const [dx, dz] = table
      ? table[i].map((v, k) => move * ratio * (v + (table[i + 1][k] - v) * (f - i)))
      : [0, 0];
    const contact = layer(Math.max(0, u), move);
    person.place(state, 0, 0);
    root.position.set(
      x + Math.sin(angle) * dx - Math.cos(angle) * dz,
      root.position.y * ratio,
      z + Math.cos(angle) * dx + Math.sin(angle) * dz
    );
    return contact;
  }
  actors.push({ root, update, place, accessories });
}
const stats = new SceneInstrumentation(scene);
const nav = document.querySelector('nav');
let shot = q.get('shot') || 'group',
  time = 0,
  paused = false;
for (const [key, [name]] of Object.entries(shots)) {
  const a = document.createElement('button');
  a.textContent = name;
  a.onclick = () => {
    shot = key;
    time = 0;
    sample(shot, time);
  };
  nav.appendChild(a);
}
const slider = document.querySelector('input');
const toggle = document.querySelector('#play');
toggle.onclick = () => {
  paused = !paused;
  toggle.textContent = paused ? 'Reproducir' : 'Pausa';
};
slider.oninput = () => {
  time = Number(slider.value);
  sample(shot, time);
};
function sample(key, t, withProps = true, radius) {
  const [name, length, ids] = shots[key];
  let sip = {};
  for (const [id, a] of actors.entries()) {
    const visible = ids.includes(id);
    a.root.setEnabled(visible);
    if (visible) {
      const result = a.place(t, key);
      if (id === 3) sip = result;
    }
  }
  const pos = (id) => actors[id].root.position;
  const center = pos(ids[0]);
  camera.alpha = 1.57;
  camera.beta = 1.44;
  camera.target.set(center.x, 1, center.z);
  camera.radius = 3.1;
  if (key === 'mate') {
    camera.alpha = 1.94 - (0.6 * t) / 7;
    camera.radius = 1.69;
    camera.target.y = 1.285;
  }
  if (key === 'phone') {
    camera.alpha = 0.82;
    camera.target.y = 1.19;
    camera.radius = 2.12;
  }
  if (key === 'bags') {
    camera.alpha = 2.2;
    camera.radius = 2.87;
    camera.target.y = 0.92;
  }
  if (key === 'talk' || key === 'pair') {
    camera.target.set((pos(1).x + pos(4).x) / 2, key === 'talk' ? 1.24 : 0.94, (pos(1).z + pos(4).z) / 2);
    camera.radius = key === 'talk' ? 2.35 : 3.16;
    camera.alpha = key === 'talk' ? 1.44 + 0.25 * Math.sin(t * 0.8) : 2.73;
  }
  if (key === 'watch') {
    camera.alpha = 1.16;
    camera.radius = 1.49;
    camera.target.y = 1.28;
  }
  if (key === 'stop') {
    camera.target.x = 0.1;
    camera.radius = 4.12;
    camera.target.y = 1.22;
  }
  if (key === 'crossing') {
    camera.alpha = 2.33;
    camera.radius = 3.4;
    camera.target.y = 0.93;
  }
  if (key === 'group') {
    camera.alpha = 1.53 + 0.19 * Math.sin(t * 0.26) + 1.06 * ramp(t, 19, 26);
    camera.target.set(
      0.07 + 1.74 * ramp(t, 7, 12) - 3.48 * ramp(t, 14, 22) - 12.8 * ramp(t, 20, 30),
      1.04,
      0.38
    );
    camera.radius = 8.4 - 1.1 * Math.sin(0.38 * t) - 5 * ramp(t, 21, 30);
  }
  if (radius) camera.radius = radius;
  camera.getViewMatrix(true);
  let triangles = 0;
  for (const a of actors)
    if (a.root.isEnabled()) {
      const lod = a.update(V.Distance(camera.position, a.root.position));
      triangles += a.accessories.select(withProps ? lod : 2);
    }
  scene.render();
  slider.max = length;
  slider.value = t;
  document.querySelector('header').textContent = name + '   /   ' + t.toFixed(2) + ' s';
  return { ...sip, triangles, draws: stats.drawCallsCounter.current };
}
await scene.whenReadyAsync();
sample(shot, 0);
window.sample = sample;
if (q.has('fixed'))
  window.measure = (key, t) => {
    sample(key, t);
    return envelope(actors[shots[key][2][0]].root, key === 'bags');
  };
window.shots = shots;
window.budgets = actors.map((a) => a.accessories.counts);
let last = performance.now();
if (!q.has('fixed'))
  engine.runRenderLoop(() => {
    const now = performance.now();
    if (!paused) time = (time + (now - last) / 1000) % shots[shot][1];
    last = now;
    sample(shot, time);
  });
window.addEventListener('resize', () => engine.resize());
