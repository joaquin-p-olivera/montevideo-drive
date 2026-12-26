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
import { fitSupport, contactDelta, route, scale, bindPose, support } from './motion.mjs';
const q = new URLSearchParams(location.search);
const view = q.get('view') || 'curb';
const face = view === 'face';
const speed = Number(q.get('speed') || (view === 'walk' ? 1.65 : 1.2));
const style = q.get('style') || (view === 'walk' ? 'scarf' : 'jacket');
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
for (const full of [false, true]) {
  const z = full ? 2.4 : -2.4;
  const camera = new ArcRotateCamera(
    'frame',
    face ? 0.26 : view === 'walk' ? 1.32 : 0.68,
    Math.PI / 2 - (face ? 0.02 : 0.07),
    face ? 0.65 : 2.94,
    new Vector3(0, face ? 1.566 : 0.885, z),
    scene
  );
  camera.minZ = 0.02;
  camera.viewport = new Viewport(full ? 0.5 : 0, 0, 0.5, 1);
  camera.layerMask = full ? 2 : 1;
  const model = await ImportMeshAsync(full ? './' + style + '.glb' : '../' + style + '-0.glb', scene, {
    pluginOptions: { gltf: { animationStartMode: 0 } },
  });
  const root = model.meshes[0];
  const body = model.meshes.find((m) => m.skeleton);
  if (model.skeletons[0].bones.length !== (full ? 80 : 13)) throw Error('Unexpected skeleton');
  if (full) {
    root.rotate(Vector3.Up(), Math.PI / 2);
    root.scaling.setAll(scale);
  }
  root.position.z = z;
  body.layerMask = camera.layerMask;
  shadows.addShadowCaster(body);
  actors.push({
    shift: view === 'walk' ? (full ? -2.4 : 2.4) : 0,
    camera,
    root,
    pose: bindPose(model.animationGroups, full),
    height: full ? support(body) : null,
  });
}
const correction = face ? () => 0 : fitSupport(actors[1], speed, view === 'walk' ? 0 : 2.5);
scene.activeCameras = actors.map((a) => a.camera);
const stats = new SceneInstrumentation(scene);
const slider = document.querySelector('input'),
  button = document.querySelector('button');
function sample(seconds) {
  const state = route(seconds + (view === 'walk' ? 1 : 0), speed, face ? 10 : view === 'walk' ? 0 : 2.5);
  for (const { pose, root, camera, height, shift } of actors) {
    pose(state);
    root.position.x = state.travel + shift;
    if (height) {
      root.position.y = -height() * scale;
      root.position.x += correction(state.travel);
    }
    camera.target.x = state.travel + shift;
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
if (q.has('fixed'))
  window.contacts = (speed, wait, count) => {
    const actor = actors[1];
    const adjust = fitSupport(actor, speed, wait);
    let previous,
      prior = 0;
    return Array.from({ length: count }, (_, i) => {
      const state = route(i / 60, speed, wait);
      actor.pose(state);
      const shoes = [];
      const floor = actor.height(shoes);
      const world = shoes.map(([x, y]) => [state.travel + x * scale, (y - floor) * scale]);
      const raw = previous ? contactDelta(previous, world) : 0;
      const dx = adjust(state.travel);
      const result = [state.travel, floor * scale, raw, raw + dx - prior, dx];
      previous = world;
      prior = dx;
      return result;
    });
  };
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
