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
  ShadowGenerator,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';

const canvas = globalThis.document.querySelector('canvas');
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
engine.displayLoadingUI = () => {};
globalThis.renderer = engine.getGlInfo().renderer;

let scene, eye;

function layout(kind, style) {
  const groups = new Map(),
    walls = [];
  function put(key, x, y) {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(Matrix.Translation(x, y, 0));
  }
  const mixed = kind === 'street';
  for (let i = 0; i < (mixed ? 9 : 1); i++) {
    const x = (i - (mixed ? 4 : 0)) * 7.8;
    put(mixed ? ['bronze', 'grille', 'timber'][i % 3] : style, x, 0);
    if (!mixed) break;
    put(i % 2 === 0 ? 'shop/books' : 'shop/coffee', x + 3.9, 0);
    for (let j = 0; j < 3; j++) {
      const center = x + 0.1 + 2.6 * j;
      walls.push(center);
      put('windows/aluminium-' + ((i + j) % 3), center, 4.5);
    }
  }
  return { groups, walls };
}

function building(walls) {
  const parts = [];
  function box(x, y, z, width, height, depth) {
    const mesh = MeshBuilder.CreateBox('wall', { width, height, depth }, scene);
    mesh.position.set(x, y, z);
    parts.push(mesh);
  }
  for (const x of walls) {
    box(x, 4.05, -0.15, 2.6, 0.9, 0.3);
    box(x, 6.25, -0.15, 2.6, 0.7, 0.3);
    for (const side of [-1, 1]) box(x + side * 1.025, 5.2, -0.15, 0.55, 1.4, 0.3);
  }
  box(0, -0.05, 1.5, 84, 0.1, 6);
  const shell = Mesh.MergeMeshes(parts, true, true);
  const mat = new StandardMaterial('Plaster', scene);
  mat.diffuseColor = new Color3(0.31, 0.28, 0.24);
  mat.specularColor = Color3.Black();
  shell.material = mat;
  shell.receiveShadows = true;
  return shell;
}

function frame() {
  engine.beginFrame();
  scene.render();
  engine.endFrame();
}

globalThis.prepare = async ({ kind, style, lod }) => {
  if (scene) scene.dispose();
  scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  scene.clearColor = new Color4(0.65, 0.77, 0.83, 1);
  const sun = new DirectionalLight('sun', new Vector3(-0.58, -1, -0.8), scene);
  sun.position.set(16, 28, 24);
  sun.intensity = 2.03;
  const sky = new HemisphericLight('sky', new Vector3(0, 1, 0.48), scene);
  sky.intensity = 1.03;
  sky.groundColor.set(0.52, 0.44, 0.37);
  eye = new FreeCamera('eye', new Vector3(0, 7, 40), scene);
  eye.minZ = 0.08;
  eye.fov = 1.22;
  eye.setTarget(new Vector3(0, 2, 0));
  const { groups, walls } = layout(kind, style);
  const shell = building(walls);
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
  shell.setEnabled(false);
  frame();
  engine._drawCalls.fetchNewFrame();
  frame();
  const draws = engine._drawCalls.current;
  shell.setEnabled(true);
  const shadows = new ShadowGenerator(2048, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.bias = 0.00025;
  shadows.normalBias = 0.012;
  shadows.setDarkness(0.23);
  for (const asset of assets) if (asset.material.alpha === 1) shadows.addShadowCaster(asset);
  await scene.whenReadyAsync();
  frame();
  return {
    units: walls.length / 3 || 1,
    triangles,
    kitTriangles,
    draws,
    kitDraws,
    materials: materials.size,
    counts: Object.fromEntries([...groups].map(([k, v]) => [k, v.length])),
  };
};

globalThis.shoot = (distance, degrees) => {
  const angle = (degrees * Math.PI) / 180;
  eye.position.set(distance * Math.sin(angle), 1.6, distance * Math.cos(angle));
  eye.setTarget(new Vector3(0, 1.6, 0));
  frame();
  return canvas.toDataURL('image/jpeg', 0.95);
};
