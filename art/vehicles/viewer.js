/* global URLSearchParams, location, document, window, performance */
import { street, pavement, contactMaterial, evening } from './stage.js';
import { hubPose, radius } from './motion.mjs';
import {
  Engine,
  Scene,
  ArcRotateCamera,
  Camera,
  Vector3,
  Color3,
  Color4,
  MeshBuilder,
  StandardMaterial,
  DirectionalLight,
  HemisphericLight,
  ShadowGenerator,
  ImportMeshAsync,
  Quaternion,
  HDRCubeTexture,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';

const params = new URLSearchParams(location.search || '?street&portrait&d=7&angle=-.92');
const canvas = document.querySelector('canvas');
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
const scene = new Scene(engine);
scene.useRightHandedSystem = true;
scene.clearColor = new Color4(0.54, 0.705, 0.875, 1);
const d = Number(params.get('d') || 3);
const lod = Number(params.get('lod') ?? (d >= 30 ? 2 : d >= 10 ? 1 : 0));
const target = new Vector3(0, 0.74, 0);
const targetOffset = target.clone();
const camera = new ArcRotateCamera('review', Number(params.get('angle') ?? -1.27), 1.31, d, target, scene);
if (params.has('chase')) camera.beta = 1.19;
camera.minZ = 0.035;
camera.fov = d <= 3 ? 1.27 : params.has('group') ? 0.81 : 0.66;
camera.attachControl(canvas, true);
camera.wheelPrecision = 50;
if (params.has('capture')) document.querySelector('nav').hidden = true;
const sun = new DirectionalLight('sun', new Vector3(-0.43, -1, 0.55), scene);
sun.position.set(5, 12, -6);
sun.intensity = 1.62;
const sky = new HemisphericLight('sky', Vector3.Up(), scene);
sky.intensity = 0.3;
sky.groundColor = new Color3(0.19, 0.18, 0.16);
const shadows = new ShadowGenerator(2048, sun);
shadows.usePercentageCloserFiltering = true;
shadows.setDarkness(0.16);
shadows.normalBias = 0.009;
shadows.bias = 0.00028;
const context = params.has('street');
if (params.has('portrait')) {
  camera.beta = 1.43;
  camera.fov = 0.475;
}
if (params.has('profile')) {
  camera.alpha = -Math.PI / 2;
  camera.beta = Math.PI / 2;
  camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
  camera.orthoRight = 2.65;
  camera.orthoLeft = -camera.orthoRight;
  camera.orthoTop = camera.orthoRight / engine.getAspectRatio(camera);
  camera.orthoBottom = -camera.orthoTop;
}
let probe;
if (context) {
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = 0.014;
  scene.fogColor = new Color3(0.65, 0.74, 0.8);
  sun.direction.set(-0.55, -1, 0.43);
  sun.position.set(6.6, 12, -5.16);
  sun.autoUpdateExtends = false;
  sun.shadowFrustumSize = 23;
}

const floor = MeshBuilder.CreateGround('asphalt', { width: 180, height: 180 }, scene);
floor.material = new StandardMaterial('pavement', scene);
floor.material.diffuseColor = new Color3(0.265, 0.282, 0.29);
floor.material.specularColor = Color3.Black();
floor.receiveShadows = true;
if (params.has('catalog')) {
  // A long lens and a seamless neutral surround for reading the metal folds.
  camera.beta = 1.514;
  camera.fov = 0.229;
  if (params.has('fit')) {
    camera.beta = 1.5562;
    camera.fov = 0.319;
  }
  // Peugeot 301 reference. Match apparent wheel diameters and wheelbase.
  if (params.has('reference')) {
    camera.alpha = 0.8362;
    camera.beta = 1.4826;
    camera.fov = 2 * Math.atan(Math.tan(0.47168 / 2) * Math.max(1, 1.85 / engine.getAspectRatio(camera)));
    camera.targetScreenOffset.x = -0.238;
    sun.specular.set(0.08, 0.08, 0.08);
    camera.radius = 5.909;
  }
  scene.clearColor.set(0.91, 0.925, 0.94, 1);
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogStart = camera.radius + 3;
  scene.fogEnd = camera.radius + 19;
  scene.fogColor.set(0.91, 0.925, 0.94);
  floor.material.diffuseColor.set(0.72, 0.73, 0.74);
  sun.direction.set(-0.36, -1, params.has('reference') ? -0.32 : 0.32);
  sun.intensity = 1.32;
  sky.intensity = 0.36;
  shadows.setDarkness(0.32);
} else pavement(scene, floor);
scene.environmentTexture = new HDRCubeTexture('studio.hdr', scene, 128);
scene.environmentIntensity = 0.6;
scene.imageProcessingConfiguration.contrast = 1.1;

const cars = [];
const shadowMat = contactMaterial(scene);
scene.shadowsEnabled = !params.has('flat');
async function add(type, x, z) {
  const { meshes } = await ImportMeshAsync('./' + type + '-' + lod + '.glb', scene);
  const root = meshes[0];
  root.position.set(x, 0, z);
  const wheels = [];
  const patch = MeshBuilder.CreateGround('contact', { width: 5.6, height: 3.1 }, scene);
  patch.position.y = 0.006;
  patch.material = shadowMat;
  patch.parent = root;
  for (const mesh of meshes.slice(1)) {
    if (params.has('clay') && mesh.name === 'Paint') {
      mesh.useVertexColors = false;
      mesh.material.albedoTexture = null;
      mesh.material.albedoColor.set(0.26, 0.29, 0.32);
    }
    if (mesh.name !== 'Glass') shadows.addShadowCaster(mesh);
    else mesh.material.needDepthPrePass = true;
    if (probe && ['Glass', 'Paint', 'Chrome'].includes(mesh.name)) {
      mesh.material.reflectionTexture = probe.cubeTexture;
      mesh.material.environmentIntensity = mesh.name === 'Glass' ? 5.7 : 1.5;
    }
    mesh.receiveShadows = true;
    if (mesh.name === 'Glass') mesh.material.directIntensity = 0.44;
    if (/^(Front|Rear)/.test(mesh.name)) wheels.push(mesh);
  }
  cars.push({ root, wheels });
}

// Distance is measured along the rear axle centreline. The instantaneous
// centre lies on that axle, so front and rear paths have different lengths.
function pose(distance) {
  const { root, wheels } = cars[0];
  const angle = distance / radius;
  root.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), -angle);
  root.position.set(
    radius * Math.sin(angle) + 1.3 * (Math.cos(angle) - 1),
    0,
    radius * (1 - Math.cos(angle)) + 1.3 * Math.sin(angle)
  );
  if (params.has('chase')) camera.target.copyFrom(root.position).addInPlace(targetOffset);
  for (const wheel of wheels) {
    const { steer, roll } = hubPose(wheel.position.x, wheel.position.z, distance);
    wheel.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), -steer).multiply(
      Quaternion.RotationAxis(new Vector3(0, 0, 1), -roll)
    );
  }
}
async function run() {
  if (context) probe = await street(scene, shadows, floor);
  await add(params.has('civil') ? 'civil' : 'taxi', 0, 0);
  if (params.has('row')) {
    cars[0].root.position.x = -47.5;
    for (let i = 1; i < 20; i++) await add(i % 2 ? 'civil' : 'taxi', 5 * i - 47.5, 0);
  }
  if (params.has('group')) {
    for (const [x, z] of [
      [-5.5, 0],
      [5.5, 0],
      [-2.75, 3],
      [2.75, 3],
    ])
      await add(x < 0 ? 'civil' : 'taxi', x, z);
  }
  if (params.has('bare')) for (const car of cars) for (const wheel of car.wheels) wheel.setEnabled(false);
  if (params.has('evening')) evening(scene, sun, sky, floor, cars[0].root);
  await scene.whenReadyAsync();
  const start = performance.now();
  let frames = 0;
  window.setDistance = (distance) => {
    pose(distance);
    render();
    return canvas.toDataURL('image/jpeg', 0.93);
  };
  function render() {
    if (params.has('move')) pose(1.4 * Math.sin((performance.now() - start) * 0.001));
    if (params.has('row'))
      for (const car of cars)
        for (const wheel of car.wheels)
          wheel.rotationQuaternion = Quaternion.RotationAxis(new Vector3(0, 0, 1), -frames * 0.2);
    const before = engine._drawCalls.current;
    scene.render();
    if (++frames >= 3)
      window.review = {
        draws: engine._drawCalls.current - before,
        renderer: engine.getGlInfo().renderer,
        version: engine.webGLVersion,
        frames,
      };
  }
  if (params.has('capture')) {
    for (let i = 0; i < 4; i++) render();
  } else engine.runRenderLoop(render);
}
run();
window.addEventListener('resize', () => engine.resize());
