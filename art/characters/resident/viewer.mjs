/* global URLSearchParams,location,document,window,performance */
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
import { route, bindPose, support } from '../v2/motion.mjs';
import { calibrate, measure, profile } from './gait.mjs';
const q = new URLSearchParams(location.search);
const view = q.get('view') || 'curb';
const face = view === 'face';
const speed = Number(q.get('speed') || (view === 'walk' ? 1.65 : 1.2));
const looks = view === 'looks';
const styles = ['plaid', 'harbor', 'sand', 'sailor'];
const style = q.get('style') || { walk: 'sand', face: 'harbor', curb: 'plaid' }[view] || 'sailor';
const waiting = face ? 10 : view === 'walk' ? 0 : 2.5;
if (!styles.includes(style) || speed < 0.5 || speed > 2 || !Number.isFinite(speed))
  throw Error('Invalid style or walking speed');
if (looks)
  document.querySelector('header').innerHTML =
    '<span>Cuadros</span><span>Puerto</span><span>Arena</span><span>Marinera</span>';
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
const tile = new DynamicTexture('tile', 256, scene, true);
const ctx = tile.getContext();
ctx.fillStyle = '#85827c';
ctx.fillRect(0, 0, 256, 256);
ctx.strokeStyle = '#565656';
ctx.lineWidth = 4;
ctx.strokeRect(0, 0, 256, 256);
tile.update();
tile.uScale = tile.vScale = 100;
const ground = MeshBuilder.CreateGround('floor', { width: 60, height: 60 }, scene);
ground.receiveShadows = true;
const mat = new StandardMaterial('slabs', scene);
mat.diffuseTexture = tile;
mat.diffuseColor = new Color3(0.68, 0.68, 0.68);
mat.specularColor = Color3.Black();
ground.material = mat;
const actors = [];
const count = looks ? 4 : 2;
for (let i = 0; i < count; i++) {
  const adjusted = looks || i === 1;
  const z = looks ? (i - 1.5) * 1.8 : (i - 0.5) * 4.8;
  const shift = view === 'walk' ? -z : 0;
  const camera = new ArcRotateCamera(
    'frame',
    face ? 0.23 : looks ? 0.38 : view === 'walk' ? 1.32 : 0.68,
    Math.PI / 2 - (face ? 0.02 : 0.07),
    face ? 0.72 : 2.86,
    new Vector3(0, face ? 1.565 : 0.85, z),
    scene
  );
  camera.minZ = 0.02;
  camera.viewport = new Viewport(i / count, 0, 1 / count, 1);
  camera.layerMask = 1 << i;
  const model = await ImportMeshAsync('./' + (looks ? styles[i] : style) + '.glb', scene, {
    pluginOptions: { gltf: { animationStartMode: 0 } },
  });
  const root = model.meshes[0];
  if (model.skeletons[0].bones.length !== 80) throw Error('Unexpected skeleton');
  root.rotate(Vector3.Up(), Math.PI / 2);
  const meshes = model.meshes.filter((m) => m.skeleton);
  for (const mesh of meshes) {
    mesh.layerMask = camera.layerMask;
    shadows.addShadowCaster(mesh);
  }
  const body = meshes.find((m) => m.material.name === 'body');
  actors.push({
    camera,
    root,
    adjusted,
    z,
    shift,
    pose: bindPose(model.animationGroups, true, profile(adjusted)),
    height: support(body),
  });
}
const correction = face ? { at: () => [0, 0] } : calibrate(actors[1], speed, waiting);
scene.activeCameras = actors.map((a) => a.camera);
const stats = new SceneInstrumentation(scene);
const slider = document.querySelector('input'),
  button = document.querySelector('button');
function sample(seconds) {
  const state = route(seconds + (view === 'walk' ? 1 : 0), speed, waiting);
  const [dx, dz] = correction.at(state.travel);
  for (const { pose, root, camera, height, shift, z, adjusted } of actors) {
    pose(adjusted ? { ...state, stride: correction.stride, speed } : state);
    root.position.x = state.travel + shift + (adjusted ? dx : 0);
    root.position.z = z + (adjusted ? dz : 0);
    root.position.y = adjusted ? -height() : 0;
    camera.target.x = state.travel + shift;
    if (looks) camera.alpha = 0.25 + seconds * 0.125;
  }
  scene.render();
  slider.value = seconds;
  document.querySelector('output').textContent =
    seconds.toFixed(2) +
    ' s · ' +
    (state.blend === 0 ? 'Espera' : state.blend < 1 ? 'Salida' : speed + ' m/s');
  return { draws: stats.drawCallsCounter.current, offset: actors[1].root.position.y };
}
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
if (q.has('fixed')) window.contacts = (speed, wait, count) => measure(actors.slice(0, 2), speed, wait, count);
sample(0);
if (!q.has('fixed'))
  engine.runRenderLoop(() => {
    const now = performance.now();
    if (playing) {
      time = (time + (now - last) / 1000) % 7;
      sample(time);
    }
    last = now;
  });
window.addEventListener('resize', () => engine.resize());
