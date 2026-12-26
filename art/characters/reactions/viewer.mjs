/* global fetch,Response,DecompressionStream,URLSearchParams,location,document,window,performance */
import { envelope } from '../life/envelope.mjs';
import { vehicles } from './vehicles.mjs';
import { street } from '../life/street.mjs';
import { shots, cues, pose, traffic, ramp } from './timeline.mjs';
import { acting } from './acting.mjs';
import { Vector3 as V, SceneInstrumentation } from '@babylonjs/core';
import { actor, bake } from '../v3/movement.mjs';
import { scale } from '../v2/motion.mjs';
import people from '../population/people.json';
import pages from '../crowd/pages.json';
import { shared, load } from '../crowd/loader.mjs';
const q = new URLSearchParams(location.search);
const canvas = document.querySelector('canvas');
const { engine, scene, shadows, camera, box } = await street(canvas);
const page = pages[0];
const materials = shared(scene, page);
for (let i = -5; i <= 5; i++) {
  const x = i * 6;
  box(null, x, 3.1, 13.6, 5.99, 6.2, 1, i % 2 ? '#b39379' : '#859593');
  for (const y of [1.45, 4.38])
    for (const k of [-1, 1]) {
      box(null, x + 1.37 * k, y, 13, 2.24, 1.92, 0.2, '#4b5b62');
      box(null, x + 1.37 * k, y - 0.97, 12.91, 2.32, 0.1, 0.32, '#ccb999');
    }
}
const drive = await vehicles(scene, box, shadows);
const raw = await fetch('../reactions/run.json.gz');
const bytes = await raw.arrayBuffer();
const clips = await (
  new Uint8Array(bytes)[0] === 31
    ? new Response(new Response(bytes).body.pipeThrough(new DecompressionStream('gzip')))
    : new Response(bytes)
).json();
let liveHorn;
const actors = [];
for (const [id, p] of people.entries()) {
  const { model, update } = await load(scene, page.actors[id], materials);
  const root = model.meshes[0];
  const female = p.key.startsWith('f');
  const person = actor(model, female, true, id);
  const ratio = p.height / p.bind / (female ? 1 : scale);
  root.scaling.scaleInPlace(ratio);

  const layer = acting(model, clips);
  for (const mesh of root.getChildMeshes()) shadows.addShadowCaster(mesh);
  const speed = [1.22, 1.2, 1.06, 1.06, 1.06, 1.22, 0, 1.12][id];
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

  function place(t) {
    const data = pose(id, t, liveHorn?.time, liveHorn?.side);
    const { x, z, yaw: angle, blend: move, run } = data;
    const travel = data.travel / ratio;
    const state = {
      seconds: t + id * 0.41,
      travel,
      speed: pace,
      blend: move,
      x: 0,
      z: 0,
      yaw: angle - Math.PI / 2,
      anticipation: 0,
    };
    person.pose(state);
    layer(data, travel);
    const f = 120 * ((travel / person.length) % 1),
      i = Math.floor(f);
    const [dx, dz] = table
      ? table[i].map((v, k) => move * (1 - run) * ratio * (v + (table[i + 1][k] - v) * (f - i)))
      : [0, 0];
    person.place(state, 0, 0);
    root.position.set(
      x + Math.sin(angle) * dx - Math.cos(angle) * dz,
      root.position.y * ratio,
      z + Math.cos(angle) * dx + Math.sin(angle) * dz
    );
  }
  actors.push({ root, update, place });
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
    liveHorn = undefined;
    shot = key;
    time = 0;
    sample(shot, time);
  };
  nav.appendChild(a);
}
const slider = document.querySelector('input');
document.querySelector('#horn').onclick = () => {
  liveHorn = { time: time + shots[shot][2], side: -1 };
  paused = false;
  toggle.textContent = 'Pausa';
};
const toggle = document.querySelector('#play');
toggle.onclick = () => {
  paused = !paused;
  toggle.textContent = paused ? 'Reproducir' : 'Pausa';
};
slider.oninput = () => {
  time = Number(slider.value);
  sample(shot, time);
};

function sample(key, seconds) {
  const [name, length, start, ids] = shots[key];
  const t = seconds + start,
    state = traffic(t);
  drive(state, t);
  for (const [id, a] of actors.entries()) {
    const active =
      ids.includes(id) && Math.abs(pose(id, t).x) < 28 && pose(id, t).z < 14 && (id !== 1 || t < 17);
    a.root.setEnabled(active);
    if (active) a.place(t);
  }
  const set = (x, z, alpha, radius, beta = 1.32, y = 1) => {
    camera.target.set(x, y, z);
    camera.alpha = alpha;
    camera.radius = radius;
    camera.beta = beta;
  };
  const follow = (id, ...args) => {
    const p = pose(id, t);
    set(p.x, p.z, ...args);
  };
  if (key === 'group') {
    if (t < 3.25) set(1.45 + 0.47 * t, 2.68, -0.49, 10.6 - 0.78 * t, 1.13);
    else if (t < 5.65) set(4.55, 2.33, 0.77, 5.84, 1.22);
    else if (t < 11) follow(1, 0.92, 5.25 + 0.6 * Math.cos(t), 1.3);
    else if (t < 18) follow(7, 0.34, 6.4, 1.06);
    else if (t < 20) set(2, 2.84, 1.03, 8.2, 1.06);
    else if (t < 28) set((t - 22) * 0.75, 1.65, 1.31, 5.3 + 0.27 * (t - 20));
    else if (t < 34) set(-0.6, 1.7, 0.45, 8, 1.27);
    else set(0.42, 1.7, -0.35, 7.2 - 2.6 * ramp(t, 34, 44), 1.19);
  } else if (key === 'approach') follow(7, 0.37, 4.5);
  else if (key === 'horn') set(4.4, 2.42, 1.47, 3.02, 1.39, 1.16);
  else if (key === 'brake') follow(7, -0.42, 4.7, 1.18);
  else if (key === 'dodge') follow(1, 0.67, 4.18);
  else if (key === 'recovery') follow(1, 1.37, 3.72);
  else if (key === 'crossing') follow(7, 0.54, 4.25, 1.24);
  else if (key === 'pass') set(0, 1.66, 0.92, 4 + Math.abs(t - 22) * 0.86);
  else set(0.34, 1.64, -0.32, 5.45, 1.25);
  camera.getViewMatrix(true);
  for (const a of actors) if (a.root.isEnabled()) a.update(V.Distance(camera.position, a.root.position));
  scene.render();
  slider.max = length;
  slider.value = seconds;
  const label = key === 'group' ? cues.filter(([s]) => s <= t).at(-1)[1] : name;
  document.querySelector('header').textContent = label + '   /   ' + seconds.toFixed(2) + ' s';
  return { label, horn: state.horn, draws: stats.drawCallsCounter.current };
}
await scene.whenReadyAsync();
sample(shot, 0);
window.sample = sample;
if (q.has('fixed'))
  window.bounds = (t, ids) =>
    ids.map((id) => {
      const a = actors[id];
      a.root.setEnabled(true);
      a.place(t);
      a.update(0);
      const { min, max } = envelope(a.root, false);
      return [min, max].map((p) => [p[0] + a.root.position.x, p[1], p[2] + a.root.position.z]);
    });
window.shots = shots;
let last = performance.now();
if (!q.has('fixed'))
  engine.runRenderLoop(() => {
    const now = performance.now();
    if (!paused) {
      const prev = time;
      time = (time + (now - last) / 1000) % shots[shot][1];
      if (prev > time) liveHorn = undefined;
    }
    last = now;
    sample(shot, time);
  });
window.addEventListener('resize', () => engine.resize());
