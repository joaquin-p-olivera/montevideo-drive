/* global URLSearchParams, location, document, window, performance */
import {
  Engine,
  DynamicTexture,
  Scene,
  ArcRotateCamera,
  Vector3,
  Color3,
  Color4,
  HemisphericLight,
  DirectionalLight,
  MeshBuilder,
  StandardMaterial,
  ImportMeshAsync,
  SceneInstrumentation,
  ShadowGenerator,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF/index.js';

const q = new URLSearchParams(location.search);
const distance = Number(q.get('m') || 3),
  lod = Number(q.get('lod') ?? (distance < 10 ? 0 : distance < 30 ? 1 : 2));
const count = Number(q.get('count') || 1),
  speed = Number(q.get('speed') || 1.2),
  mode = q.has('source') ? 'wait' : q.get('clip') || 'sequence';
const canvas = document.querySelector('canvas'),
  engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
const scene = new Scene(engine);
scene.useRightHandedSystem = true;
scene.clearColor = new Color4(0.74, 0.81, 0.85, 1);
const camera = new ArcRotateCamera(
  'review',
  Number(q.get('angle') || 0.59),
  Math.PI / 2 - 0.07,
  distance,
  new Vector3(0, 0.89, 0),
  scene
);
camera.minZ = 0.04;
camera.attachControl(canvas, true);
const sky = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
sky.intensity = 1.25;
sky.groundColor = new Color3(0.54, 0.48, 0.44);
const sun = new DirectionalLight('sun', new Vector3(-0.65, -1, 0.35), scene);
sun.intensity = 2.25;
const floor = MeshBuilder.CreateGround('floor', { width: 150, height: 150 }, scene);
const material = new StandardMaterial('concrete', scene);
const tiles = new DynamicTexture('pavement', 256, scene, true);
const ctx = tiles.getContext();
ctx.fillStyle = '#88857e';
ctx.fillRect(0, 0, 256, 256);
ctx.strokeStyle = '#656360';
ctx.lineWidth = 7;
ctx.strokeRect(0, 0, 256, 256);
tiles.uScale = tiles.vScale = 250;
tiles.update();
material.diffuseTexture = tiles;
material.diffuseColor = new Color3(0.54, 0.54, 0.54);
material.specularColor = Color3.Black();
floor.material = material;
const shadows = q.has('flat') ? null : new ShadowGenerator(1024, sun);
if (shadows) {
  shadows.usePercentageCloserFiltering = true;
  shadows.bias = 0.0002;
  floor.receiveShadows = true;
  sun.shadowMinZ = -10;
  sun.shadowMaxZ = 10;
}
const actors = [];
for (let i = 0; i < count; i++) {
  const style = i % 2 ? 'scarf' : q.get('style') || 'jacket';
  const model = await ImportMeshAsync(
    q.has('source') ? './target/source.glb' : `./${style}-${lod}.glb`,
    scene
  );
  const root = model.meshes[0];
  if (q.has('source')) root.rotate(Vector3.Up(), Math.PI / 2);
  shadows?.addShadowCaster(root, true);
  const groups = {};
  for (const group of model.animationGroups) {
    group.stop();
    group.start(true);
    group.pause();
    groups[group.name] = group;
  }
  const offset = (i - (count - 1) / 2) * 0.82;
  root.position.z = offset;
  root.position.x = -offset * 0.65;
  actors.push({ root, groups, x: root.position.x });
}
const stats = new SceneInstrumentation(scene);
function sample(seconds) {
  let clip = mode,
    t = seconds,
    travel = 0;
  if (mode === 'sequence') {
    t = seconds % (3 + (3.5 * 1.2) / speed);
    clip = t < 3 ? 'wait' : t < 3 + 0.6 / speed ? 'start' : 'walk';
    if (clip !== 'wait') t = ((t - 3) * speed) / 1.2;
    if (clip === 'walk') {
      travel = 0.3 + (t - 0.5) * 1.2;
    }
    if (clip === 'start') travel = 1.2 * t * t;
  } else if (clip === 'walk') {
    travel = t * speed;
    t *= speed / 1.2;
  }
  for (const [i, actor] of actors.entries()) {
    const group = actor.groups[clip];
    group.goToFrame(
      group.from +
        (((t + (mode === 'walk' ? i * 0.27 : 0)) * group.targetedAnimations[0].animation.framePerSecond) %
          (group.to - group.from))
    );
    actor.root.position.x = actor.x + travel;
  }
  camera.target.x = travel;
  scene.render();
  const draws = stats.drawCallsCounter.current;
  document.querySelector('output').textContent =
    `P3D  /  ${clip}  ·  LOD ${lod}  ·  ${distance} m  ·  ×${count}  ·  ${draws} draws incl. floor`;
  return draws;
}
await scene.whenReadyAsync();
window.sample = sample;
if (q.has('fixed')) sample(0);
else {
  const start = performance.now();
  engine.runRenderLoop(() => sample((performance.now() - start) / 1000));
}
window.addEventListener('resize', () => engine.resize());
