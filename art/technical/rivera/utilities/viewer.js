import {
  Engine,
  Scene,
  FreeCamera,
  Vector3,
  Matrix,
  Color3,
  Color4,
  DirectionalLight,
  HemisphericLight,
  ImportMeshAsync,
  MeshBuilder,
  Mesh,
  StandardMaterial,
  DynamicTexture,
  ShadowGenerator,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';

const canvas = globalThis.document.querySelector('canvas');
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
engine.displayLoadingUI = () => {};
globalThis.renderer = engine.getGlInfo().renderer;

let scene, eye;

const bays = 8;
const floors = 3;
function layout() {
  const groups = new Map();
  function put(key, x, y) {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(Matrix.Translation(x, y, 0));
  }
  let seed = 400;
  for (let i = -4; i < 4; i++) {
    const x = i * 3.6;
    put(i % 2 ? 'garages/wood' : 'garages/shutter', x, 0);
    put('sidewalks/drive', x, 0);
    put('span', x, 3.48);
    if (i % 2 === 0) put('box', x - 1.2, 3.48 - (0.12 * 5) / 9);
    if (i % 2 === 0) put('foot', x - 1.59, 0);
    for (let j = 0; j < floors; j++) {
      const base = 3.6 + 3 * j;
      if (i % 2 === 0) put('pipe', x - 1.59, base);
      seed = (1664525 * seed + 1013904223) >>> 0;
      put('windows/aluminium-' + (seed % 3), x - 0.28, base + 0.9);
      if (i === 0 && j === 0) put('split', x + 0.96, base + 1.16);
      else if (i === -1 && j === 0) put('aged', x + 0.96, base + 1.16);
      else if (seed % 5 < 3) put(seed % 2 ? 'aged' : 'split', x + 0.96, base + 1.16);
    }
    if (i % 2 === 0) put('head', x - 1.59, 3.6 + 3 * floors);
  }
  return groups;
}

function road() {
  const mesh = MeshBuilder.CreateGround('road', { width: 140, height: 140 }, scene);
  mesh.position.y = -0.15;

  const mat = new StandardMaterial('Asphalt', scene);
  // Neutral asphalt for judging curb contrast. Only used in the viewer.
  const asphalt = new DynamicTexture('grain', 512, scene, true);
  const ctx = asphalt.getContext();
  const pixels = ctx.createImageData(512, 512);
  let seed = 392;
  for (let i = 0; i < pixels.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const v = 88 + (seed >>> 26);
    pixels.data.set([v, v, v + 2, 255], i);
  }
  ctx.putImageData(pixels, 0, 0);
  asphalt.update();
  asphalt.uScale = asphalt.vScale = 48;
  mat.diffuseTexture = asphalt;
  mat.diffuseColor = new Color3(0.28, 0.28, 0.28);
  mat.specularColor = Color3.Black();
  mesh.material = mat;
  mesh.receiveShadows = true;
  const fixtures = [mesh];
  const wall = new StandardMaterial('Stucco', scene);
  wall.diffuseColor = new Color3(0.53, 0.45, 0.35);
  wall.specularColor = Color3.Black();
  const plaster = new DynamicTexture('stucco', 512, scene, true);
  const brush = plaster.getContext();
  for (let i = 0; i < pixels.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const v = 225 + (seed >>> 27);
    pixels.data.set([v, v, v, 255], i);
  }
  brush.putImageData(pixels, 0, 0);
  plaster.update();
  wall.diffuseTexture = plaster;
  const parts = [];
  function panel(x, y, width, height) {
    const m = MeshBuilder.CreateBox('infill', { width, height, depth: 0.24 }, scene);
    m.position.set(x, y + height / 2, -0.12);
    parts.push(m);
  }
  for (let i = -4; i < 4; i++) {
    const x = i * 3.6;
    for (let j = 0; j < floors; j++) {
      const y = 3.6 + 3 * j;
      panel(x, y, 3.6, 0.9);
      panel(x - 1.415, y + 0.9, 0.77, 1.4);
      panel(x + 1.135, y + 0.9, 1.33, 1.4);
      panel(x, y + 2.3, 3.6, 0.7);
    }
    panel(x, 3.6 + 3 * floors, 3.6, 0.42);
  }
  const infill = Mesh.MergeMeshes(parts, true, true);
  infill.material = wall;
  infill.receiveShadows = true;
  fixtures.push(infill);
  return fixtures;
}

function frame() {
  engine.beginFrame();
  scene.render();
  engine.endFrame();
}

globalThis.prepare = async (lod) => {
  if (scene) scene.dispose();
  scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  scene.clearColor = new Color4(0.65, 0.77, 0.83, 1);
  const sun = new DirectionalLight('sun', new Vector3(-0.78, -1, -0.34), scene);
  sun.position.set(21.84, 28, 9.52);
  sun.shadowMinZ = 1;
  sun.shadowMaxZ = 85;
  sun.intensity = 2.03;
  const sky = new HemisphericLight('sky', new Vector3(0, 1, 0.48), scene);
  sky.intensity = 1.03;
  sky.groundColor.set(0.52, 0.44, 0.37);
  eye = new FreeCamera('eye', new Vector3(0, 7, 40), scene);
  eye.minZ = 0.08;
  eye.fov = 0.87;
  eye.setTarget(new Vector3(0, 2, 0));
  const groups = layout();
  const shell = road();
  const materials = new Map();
  const assets = [];
  let triangles = 0,
    kitTriangles = 0,
    kitDraws = 0;
  for (const [key, placements] of groups) {
    const { meshes } = await ImportMeshAsync('/' + key + '-' + lod + '.glb', scene);
    const buffer = new Float32Array(16 * placements.length);
    placements.forEach((m, i) => m.copyToArray(buffer, 16 * i));
    for (const mesh of meshes.filter((m) => m.getTotalIndices())) {
      const family = key.includes('/') ? key.split('/')[0] : 'kit';
      const material = family + mesh.material.name;
      if (!materials.has(material)) materials.set(material, mesh.material);
      mesh.material = materials.get(material);
      mesh.thinInstanceSetBuffer('matrix', buffer, 16, true);
      mesh.receiveShadows = true;
      const count = (mesh.getTotalIndices() / 3) * placements.length;
      triangles += count;
      if (family === 'kit') {
        kitTriangles += count;
        kitDraws++;
      }
      assets.push(mesh);
    }
  }
  await scene.whenReadyAsync();
  for (const m of shell) m.setEnabled(false);
  frame();
  engine._drawCalls.fetchNewFrame();
  frame();
  const draws = engine._drawCalls.current;
  for (const m of shell) m.setEnabled(true);
  const shadows = new ShadowGenerator(2048, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.bias = 0.00005;
  shadows.normalBias = 0.005;
  shadows.setDarkness(0.23);
  for (const asset of assets) if (asset.material.alpha === 1) shadows.addShadowCaster(asset);
  await scene.whenReadyAsync();
  frame();
  shadows.getShadowMap().refreshRate = 0; // Fixed light and static casters.
  return {
    bays,
    triangles,
    kitTriangles,
    draws,
    kitDraws,
    materials: materials.size,
    counts: Object.fromEntries([...groups].map(([k, v]) => [k, v.length])),
  };
};

globalThis.shoot = (x, y, distance, degrees, height = 1.6) => {
  const a = (degrees * Math.PI) / 180;
  eye.position.set(x + distance * Math.sin(a), height, distance * Math.cos(a));
  eye.setTarget(new Vector3(x, y, 0));
  frame();
  return canvas.toDataURL('image/jpeg', 0.94);
};
globalThis.passBy = (i) => {
  const x = -13 + 0.31 * i;
  eye.position.set(x, 1.32, 6.4);
  eye.setTarget(new Vector3(x + 3.1, 4.32, 0));
  frame();
  return canvas.toDataURL('image/jpeg', 0.94);
};
