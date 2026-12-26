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
  PBRMaterial,
  DynamicTexture,
  ShadowGenerator,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';

const canvas = globalThis.document.querySelector('canvas');
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
engine.displayLoadingUI = () => {};
globalThis.renderer = engine.getGlInfo().renderer;

let scene, eye;

const sites = [-9.6, -4.8, 0, 4.8, 9.6];
function layout() {
  const groups = new Map();
  function put(key, x, y, z = 0, scale = 1, angle = 0) {
    if (!groups.has(key)) groups.set(key, []);
    const matrix = Matrix.Scaling(scale, scale, scale).multiply(Matrix.RotationY(angle));
    matrix.setTranslationFromFloats(x, y, z);
    groups.get(key).push(matrix);
  }
  for (let i = -4; i < 4; i++) put('sidewalks/plain', (i + 0.5) * 3.6, 0);
  sites.forEach((x, i) => {
    put('entrances/bronze', x, 0);
    put('balconies/iron', x, 3.9);
    put('balconies/door-1', x - 1.2, 3.9);
    put('windows/aluminium-1', x + 1.2, 4.8);
    if (i > 0) put('balconies/screen', x - 2.4, 3.9);
    if (i !== 3) put('geranium', x + 1.69, 3.9, 0.68, 0.84 + i * 0.055);
    if (i % 2 === 0) {
      put('fern', x + 0.56, 3.9, 0.5, 1, 0.31 * i);
      put('rosette', x + 1.06, 3.9, 0.61, 0.83, i);
    }
    if (i === 2 || i === 4) {
      put('fern', x - 1.54, 0, 0.49, 0.95, i * 0.7);
      put('rosette', x - 2.08, 0, 0.57, 1, i);
      put('ivy', x - 2.57, 0, 0, i === 2 ? 1 : 0.81);
    }
    if (i === 0 || i === 2) put('hedge', x + 2.4, 0, 0.51, 0.86 + 0.04 * i);
    if (i === 0) put('geranium', x - 1.9, 0, 0.43);
    if (i === 1) put('geranium', x + 1.75, 0, 0.44, 0.88);
  });
  for (const s of [-1, 1]) put('balconies/return-iron', s * 11.94, 3.9, 0.52, 1, (s * Math.PI) / 2);
  return groups;
}
function road() {
  const mesh = MeshBuilder.CreateGround('road', { width: 140, height: 140 }, scene);
  mesh.position.y = -0.15;

  const mat = new PBRMaterial('Asphalt', scene);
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
  mat.albedoTexture = asphalt;
  mat.albedoColor = new Color3(0.46, 0.46, 0.46);
  mat.metallic = 0;
  mesh.material = mat;
  mesh.receiveShadows = true;
  const fixtures = [mesh];
  const wall = new PBRMaterial('Stucco', scene);
  wall.albedoColor = new Color3(0.65, 0.55, 0.4);
  wall.metallic = 0;
  const plaster = new DynamicTexture('stucco', 512, scene, true);
  const brush = plaster.getContext();
  for (let i = 0; i < pixels.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const v = 225 + (seed >>> 27);
    pixels.data.set([v, v, v, 255], i);
  }
  brush.putImageData(pixels, 0, 0);
  plaster.update();
  wall.albedoTexture = plaster;
  const parts = [];
  function panel(x, y, width, height) {
    const m = MeshBuilder.CreateBox('infill', { width, height, depth: 0.24 }, scene);
    m.position.set(x, y + height / 2, -0.12);
    parts.push(m);
  }
  for (const x of sites) {
    for (const side of [-1, 1]) {
      panel(x + side * 1.8, 0, 1.2, 3.6);
      panel(x + side * 2.175, 3.9, 0.45, 2.3);
    }
    panel(x, 3.6, 4.8, 0.3);
    panel(x, 3.9, 0.9, 2.3);
    panel(x + 1.2, 3.9, 1.5, 0.9);
    panel(x, 6.2, 4.8, 0.72);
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
  eye.fov = 0.88;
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
  globalThis.shoot = (x, z, d, a, h, y, fov = 0.88) => {
    eye.position.set(x + d * Math.sin(a), h, z + d * Math.cos(a));
    eye.fov = fov;
    eye.setTarget(new Vector3(x, y, z));
    frame();
    return canvas.toDataURL('image/jpeg', 0.94);
  };
  return {
    sites,
    triangles,
    kitTriangles,
    draws,
    kitDraws,
    materials: materials.size,
    counts: Object.fromEntries([...groups].map(([k, v]) => [k, v.length])),
  };
};
