import { workshop } from './objects.mjs';
import {
  Engine,
  Scene,
  ArcRotateCamera,
  Vector3,
  Color4,
  Color3,
  DirectionalLight,
  HemisphericLight,
  MeshBuilder,
  Mesh,
  StandardMaterial,
  DynamicTexture,
  ShadowGenerator,
  ImportMeshAsync,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF/index.js';
export async function street(canvas) {
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  scene.clearColor = new Color4(0.59, 0.78, 0.89, 1);
  const sky = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
  sky.intensity = 1.05;
  sky.groundColor = new Color3(0.55, 0.49, 0.45);
  const sun = new DirectionalLight('sun', new Vector3(0.52, -1, -0.62), scene);
  sun.intensity = 1.9;
  sun.shadowMinZ = -12;
  sun.shadowMaxZ = 12;
  const shadows = new ShadowGenerator(512, sun);
  shadows.bias = 0.0001;
  shadows.usePercentageCloserFiltering = true;
  shadows.filteringQuality = ShadowGenerator.QUALITY_LOW;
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
  const camera = new ArcRotateCamera('street', 1.57, 1.45, 8, new Vector3(0, 1, 0), scene);
  camera.minZ = 0.035;
  const { box, props } = workshop(scene);
  const road = box(null, 0, -0.102, 6, 58, 0.21, 5.9, '#363c42');
  road.receiveShadows = true;
  box(null, 0, 0.014, 3, 58, 0.036, 0.2, '#b1a390');
  for (let i = -11; i <= 11; i++) {
    box(null, i * 2, 0.002, 0.1, 0.012, 0.004, 5.6, '#4b4a46');
    box(null, i * 3, 0.005, 6, 1.45, 0.006, 0.11, '#eae4cc');
  }
  for (let i = 0; i < 6; i++) box(null, 4.5, 0.005, 3.45 + i * 0.81, 2, 0.006, 0.41, '#d9d4c8');
  for (let i = -7; i <= 7; i++) {
    const x = i * 4.2;
    box(null, x, 2.9, -5, 4.19, 5.8, 0.4, ['#c4ae8e', '#849893', '#bb886f', '#ccc2ab'][Math.abs(i) % 4]);
    for (const y of [1.4, 4.25]) {
      box(null, x, y, -4.74, 3.26, 2.08, 0.12, '#424f54');
      for (const side of [-1, 1]) box(null, x + side * 0.78, y, -4.64, 0.055, 2.08, 0.08, '#978e7e');
      box(null, x, y - 1.02, -4.61, 3.44, 0.1, 0.24, '#ddd0b2');
    }
    box(null, x, 2.7, -4.5, 4.18, 0.19, 0.75, '#536458');
  }
  for (const material of scene.materials.slice()) {
    const pieces = scene.meshes.filter((m) => m.name === 'piece' && m.material === material);
    if (pieces.length > 1) Mesh.MergeMeshes(pieces, true, true);
  }
  const stop = await ImportMeshAsync('../../technical/rivera/stops/timber-1.glb', scene);
  const shelter = stop.meshes[0];
  shelter.rotationQuaternion = null;
  shelter.rotation.y = -Math.PI / 2;
  shelter.position.z = -1.3;
  for (const mesh of stop.meshes.slice(1)) {
    mesh.receiveShadows = true;
    shadows.addShadowCaster(mesh);
  }
  return { engine, scene, shadows, camera, box, props };
}
