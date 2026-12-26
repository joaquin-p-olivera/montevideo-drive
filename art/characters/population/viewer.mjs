/* global URLSearchParams,location,document,window,performance */
import { promenade } from '../v3/promenade.mjs';
import {
  Engine,
  Scene,
  ArcRotateCamera,
  Vector3,
  Texture,
  Color4,
  Color3,
  DirectionalLight,
  HemisphericLight,
  MeshBuilder,
  StandardMaterial,
  DynamicTexture,
  ShadowGenerator,
  SceneInstrumentation,
  ImportMeshAsync,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF/index.js';
import { hz } from '../v3/path.mjs';
import { actor, bake } from '../v3/movement.mjs';
import { scale } from '../v2/motion.mjs';
import people from './people.json';
const q = new URLSearchParams(location.search);
const canvas = document.querySelector('canvas');
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
const scene = new Scene(engine);
scene.useRightHandedSystem = true;
scene.clearColor = new Color4(0.68, 0.77, 0.81, 1);
const sky = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
sky.intensity = 1.05;
sky.groundColor = new Color3(0.55, 0.49, 0.45);
const sun = new DirectionalLight('sun', new Vector3(-0.67, -1, 0.44), scene);
sun.intensity = 1.9;
sun.shadowMinZ = -12;
sun.shadowMaxZ = 12;
const shadows = new ShadowGenerator(1024, sun);
shadows.bias = 0.0001;
shadows.usePercentageCloserFiltering = true;
const ground = MeshBuilder.CreateGround('floor', { width: 120, height: 60 }, scene);
ground.receiveShadows = true;
const mat = new StandardMaterial('slabs', scene);
const tile = new DynamicTexture('pavement', 256, scene, true);
const ctx = tile.getContext();
ctx.fillStyle = '#898884';
ctx.fillRect(0, 0, 256, 256);
ctx.fillStyle = '#656663';
ctx.fillRect(126, 0, 4, 256);
ctx.fillRect(0, 126, 256, 4);
tile.update();
tile.uScale = 200;
tile.vScale = 100;
mat.diffuseTexture = tile;
mat.diffuseColor = new Color3(0.68, 0.68, 0.68);
mat.specularColor = Color3.Black();
ground.material = mat;
const chosen = people.find((p) => p.key === q.get('id'));
const group = !chosen;
const cast = group ? people : chosen.styles.map(() => chosen);
const camera = new ArcRotateCamera('walk', 1.32, 1.4, 6, new Vector3(0, 0.85, 0), scene);
camera.minZ = 0.04;
if (group) promenade(scene);
const nav = document.querySelector('nav');
for (const p of people) {
  const a = document.createElement('a');
  a.href = '?id=' + p.key;
  a.textContent = p.name;
  if (p === chosen) a.className = 'active';
  nav.appendChild(a);
}
const mixed = [1, 0, 2, 1, 0, 3, 2, 1];
const cycle = group ? 10 : 4;
const castMembers = [];
const metrics = [];
for (const [id, p] of cast.entries()) {
  const style = p.styles[group ? mixed[id] : id];
  const model = await ImportMeshAsync(style.model, scene, {
    pluginOptions: { gltf: { animationStartMode: 0 } },
  });
  const root = model.meshes[0];
  const meshes = model.meshes.filter((m) => m.skeleton);
  if (model.skeletons[0].bones.length !== 80 || meshes.length !== style.materials)
    throw Error(p.key + ' rig');
  if (style.texture) {
    const material = meshes.find((m) => m.material.name === 'body' || meshes.length === 1).material;
    const replacement = new Texture(style.texture, scene, false, false);
    replacement.gammaSpace = true;
    const original = material.albedoTexture;
    material.albedoTexture = replacement;
    original.dispose();
  }
  for (const m of meshes) shadows.addShadowCaster(m);
  const female = p.key.startsWith('f');
  const person = actor(model, female, true, people.indexOf(p));
  const ratio = p.height / p.bind / (female ? 1 : scale);
  root.scaling.scaleInPlace(ratio);
  // Evaluate V3 in its native metres, then scale the entire pose and correction.
  const lane = group ? ((id % 2) - 0.5) * 1.35 : 0;
  const offset = group ? (id - 3.5) * 0.97 + lane * 0.22 : 0;
  const path = Array.from({ length: cycle * hz + 1 }, (_, j) => {
    const t = j / hz;
    const angle = t * 0.72 + id * 1.67;
    const d = group ? 1.28 * t + 0.18 * Math.sin(angle) : 1.2 * t;
    const speed = group ? 1.28 + 0.18 * 0.72 * Math.cos(angle) : 1.2;
    return {
      seconds: t + (group ? id * 0.75 : 0),
      speed: speed / ratio,
      travel: d / ratio + person.length * (group ? 1 + id * 0.31 : 1),
      x: d / ratio,
      z: 0,
      yaw: 0,
      blend: 1,
      anticipation: 0,
    };
  });
  // The long toe on f08 brushes the ground during swing. Do not
  // anchor a swinging shoe when it overtakes the planted foot.
  let previous;
  const contact = {
    points(state) {
      const points = person.points(state);
      if (previous)
        for (const [k, point] of points.entries()) {
          if (point[0] - previous[k][0] > (0.5 * state.speed) / hz) point[1] = Infinity;
        }
      previous = points;
      return points;
    },
  };
  const { offsets, peak, mean, radius } = bake(p.key === 'f08' ? contact : person, path, true);
  metrics.push({
    key: p.key,
    style: style.name,
    peak: peak * ratio,
    mean: mean * ratio,
    radius: radius * ratio,
    stride: person.length * ratio,
  });
  castMembers.push((t, close) => {
    const j = Math.min(path.length - 2, Math.floor(t * hz));
    const mix = (a, b) => a + (b - a) * (t * hz - j);
    const state = {};
    for (const key in path[j]) state[key] = mix(path[j][key], path[j + 1][key]);
    person.pose(state);
    person.place(state, ...offsets[j].map((v, k) => mix(v, offsets[j + 1][k])));
    root.position.scaleInPlace(ratio);
    root.position.x += offset;
    root.position.z += group ? lane : (1.5 - id) * 1.04;
    root.setEnabled(!close || id === 0);
  });
}
const instrument = new SceneInstrumentation(scene);
const title = document.querySelector('header');
title.textContent = group
  ? 'Montevideo   /   Ocho peatones'
  : chosen.name + '   /   ' + chosen.styles.map((s) => s.name).join('   ·   ');
function sample(t, close = false) {
  close = close && !group;
  castMembers.forEach((fn) => fn(t, close));
  camera.alpha = group ? 1.4 : close ? -0.53 + 0.55 * t : 0.08 + 0.055 * t;
  camera.beta = group ? 1.36 : close ? 1.555 : 1.47;
  camera.radius = group ? 6.8 : close ? 1.03 : 3.23;
  camera.target.set(
    group ? t * 1.28 + 0.39 : t * 1.2,
    group ? 0.89 : close ? chosen.height - 0.31 : 0.86,
    close ? 1.56 : 0
  );
  scene.render();
  return instrument.drawCallsCounter.current;
}
let time = 0,
  paused = false,
  portrait = false,
  last = performance.now();
const button = document.querySelector('button');
button.onclick = () => {
  paused = !paused;
  button.textContent = paused ? 'Reproducir' : 'Pausa';
};
const toggle = document.querySelector('#portrait');
toggle.hidden = group;
toggle.onclick = () => {
  portrait = !portrait;
  time = 0;
  toggle.textContent = portrait ? 'Vestuario' : 'Retrato';
};
await scene.whenReadyAsync();
sample(0);
window.metrics = metrics;
window.textureSizes = () =>
  engine.getLoadedTexturesCache().map((tex) => [tex.width, tex.height, tex.generateMipMaps]);
window.sample = sample;
if (!q.has('fixed'))
  engine.runRenderLoop(() => {
    const now = performance.now();
    if (!paused) time = (time + (now - last) / 1000) % (portrait ? 2 : cycle);
    last = now;
    sample(time, portrait);
  });
window.addEventListener('resize', () => engine.resize());
