/* global URLSearchParams,location,document,window,performance */
import { promenade } from './promenade.mjs';
import {
  Engine,
  Scene,
  ArcRotateCamera,
  Vector3,
  Viewport,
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
import { duration, group, route, hz } from './path.mjs';
import { verify } from './checks.mjs';
import { actor, bake, prepareStop } from './movement.mjs';
const q = new URLSearchParams(location.search);
const view = q.get('view') || 'woman';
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
const crowd = view === 'group';
if (crowd) promenade(scene);
const female = view === 'woman';
const path = route(female ? 1 : -1);
const styles = [
  'resident/harbor',
  'v2/scarf',
  'resident/sand',
  'resident/sailor',
  'v2/jacket',
  'resident/plaid',
];
const cameras = Array.from({ length: crowd ? 1 : 2 }, (_, i) => {
  const camera = new ArcRotateCamera(
    'frame',
    crowd ? 1.22 : 1.03,
    Math.PI / 2 - (crowd ? 0.23 : 0.14),
    crowd ? 6.5 : 2.96,
    new Vector3(0, 0.87, 0),
    scene
  );
  camera.minZ = 0.04;
  camera.viewport = new Viewport(crowd ? 0 : i / 2, 0, crowd ? 1 : 0.5, 1);
  camera.layerMask = 1 << i;
  return camera;
});
scene.activeCameras = cameras;
const people = [];
const metrics = [];
for (let i = 0; i < (crowd ? 6 : 2); i++) {
  const style = crowd ? styles[i] : female ? 'resident/sand' : 'v2/jacket';
  const model = await ImportMeshAsync('../' + style + '.glb', scene, {
    pluginOptions: { gltf: { animationStartMode: 0 } },
  });
  if (model.skeletons[0].bones.length !== 80) throw Error('Unexpected rig');
  for (const m of model.meshes.filter((m) => m.skeleton)) {
    m.layerMask = crowd ? 1 : 1 << i;
    shadows.addShadowCaster(m);
  }
  const person = actor(model, style.startsWith('resident'), crowd || i === 1, crowd ? i : female ? 1 : 0);
  const track = crowd
    ? Array.from({ length: 30 * hz + 1 }, (_, j) => group(j / hz, i))
    : i === 1
      ? prepareStop(path, female)
      : path;
  if (!crowd && i === 1 && q.has('fixed')) window.verify = () => verify(person, track);
  const { offsets, ...stats } = bake(person, track, crowd || i === 1);
  metrics.push(stats);
  people.push((t) => {
    const f = t * hz,
      j = Math.min(track.length - 2, Math.floor(f));
    const mix = (a, b) => a + (b - a) * (f - j);
    const state = {};
    for (const key in track[j]) state[key] = mix(track[j][key], track[j + 1][key]);
    const shift = crowd ? 0 : (i - 0.5) * 13.2;
    state.z += shift;
    person.pose(state);
    person.place(state, ...offsets[j].map((d, k) => mix(d, offsets[j + 1][k])));
    if (!crowd) {
      cameras[i].target.set(state.x, 0.86, state.z);
    } else cameras[0].target.x = t * 1.28 + 0.46;
    return state;
  });
}
const stats = new SceneInstrumentation(scene);
const slider = document.querySelector('input'),
  button = document.querySelector('button');
slider.max = crowd ? 30 : duration;
if (crowd) document.querySelector('header').textContent = 'P3D · Seis peatones en simultáneo';
function sample(seconds) {
  const state = people.map((fn) => fn(seconds))[0];
  scene.render();
  slider.value = seconds;
  const label = crowd
    ? 'Seis peatones'
    : state.speed.toFixed(2) + ' m/s   ·   ' + Math.round((state.yaw * 180) / Math.PI) + '°';
  document.querySelector('output').textContent = seconds.toFixed(2) + ' s   ·   ' + label;
  return { label, draws: stats.drawCallsCounter.current };
}
window.metrics = metrics;
await scene.whenReadyAsync();
let time = 0,
  playing = !q.has('fixed'),
  last = performance.now();
button.onclick = () => {
  playing = !playing;
  button.textContent = playing ? 'Pausa' : 'Reproducir';
};
slider.oninput = () => {
  time = Number(slider.value);
  sample(time);
};
window.sample = sample;
sample(0);
if (!q.has('fixed'))
  engine.runRenderLoop(() => {
    const now = performance.now();
    if (playing) {
      time = (time + (now - last) / 1000) % Number(slider.max);
      sample(time);
    }
    last = now;
  });
window.addEventListener('resize', () => engine.resize());
