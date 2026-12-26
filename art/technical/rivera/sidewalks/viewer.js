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

const grade = 0.02;
function layout() {
  const groups = new Map();
  function put(key, x, z, angle = 0, sink = 0) {
    if (!groups.has(key)) groups.set(key, []);
    const m = Matrix.RotationY(angle);
    m.setTranslationFromFloats(x, sink, z);
    groups.get(key).push(m);
  }
  const kinds = ['post', 'patch', 'plain', 'drive', 'plain', 'ramp', 'patch', 'plain'];
  put('turn', 0, 0);
  for (let i = 0; i < 8; i++) {
    const offset = -1.8 - 3.6 * i;
    put(kinds[i], offset, 0);
    put(kinds[(i + 5) % 8], 0, offset, Math.PI / 2);
  }
  put('signals/signal-0', -1.8, 2.4, 0, -0.003);
  put('shop/coffee', -2.7, 0);
  put('entrances/bronze', -6.6, 0);
  put('shop/books', 0, -2.7, Math.PI / 2);
  return groups;
}

function road() {
  const mesh = MeshBuilder.CreateGround('road', { width: 140, height: 140 }, scene);
  mesh.position.y = -0.15;
  mesh.rotation.z = Math.atan(grade);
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
  return mesh;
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
  eye.fov = 0.94;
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
    const slope = Matrix.Identity();
    slope.setRowFromFloats(0, 1, grade, 0, 0);
    placements.forEach((m, i) => m.multiply(slope).copyToArray(buffer, 16 * i));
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
  shadows.bias = 0.00005;
  shadows.normalBias = 0.005;
  shadows.setDarkness(0.23);
  for (const asset of assets) if (asset.material.alpha === 1) shadows.addShadowCaster(asset);
  await scene.whenReadyAsync();
  frame();
  shadows.getShadowMap().refreshRate = 0; // Fixed light and static casters.
  return {
    units: 17,
    triangles,
    kitTriangles,
    draws,
    kitDraws,
    materials: materials.size,
    counts: Object.fromEntries([...groups].map(([k, v]) => [k, v.length])),
  };
};

globalThis.shoot = (x, z, distance, degrees, height = 1.6) => {
  const angle = (degrees * Math.PI) / 180;
  const px = x + distance * Math.sin(angle);
  eye.position.set(px, height + grade * px, z + distance * Math.cos(angle));
  eye.setTarget(new Vector3(x, grade * x, z));
  frame();
  return canvas.toDataURL('image/jpeg', 0.95);
};

// A constant-radius bend with straight entry and exit. Focus follows the curb.
globalThis.bend = (step) => {
  const a = (step * Math.PI) / 64;
  const phase = Math.max(0, Math.min(Math.PI / 2, a));
  const dx = Math.min(a, 0) * 6,
    dz = Math.min(Math.PI / 2 - a, 0) * 6;
  const x = dx + 6 * Math.sin(phase),
    z = dz + 6 * Math.cos(phase);
  eye.position.set(x, 1.3 + grade * x, z);
  const tx = dx + 3 * Math.sin(phase) + 1.4 * Math.cos(phase);
  eye.setTarget(new Vector3(tx, grade * tx, dz + 3 * Math.cos(phase) - 1.4 * Math.sin(phase)));
  frame();
  return canvas.toDataURL('image/jpeg', 0.96);
};
