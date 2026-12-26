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
  const kinds = ['gate', 'open', 'wood', 'shutter'];
  for (let i = -4; i < 4; i++) {
    const x = 7.2 * i;
    put(kinds[(i + 4) % 4], x, 0);
    put('sidewalks/drive', x, 0);
    put('sidewalks/plain', x + 3.6, 0);
    put('entrances/bronze', x + 3.6, 0);
  }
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
  const fixtures = [mesh];
  const wall = new StandardMaterial('Stucco', scene);
  wall.diffuseColor = new Color3(0.53, 0.45, 0.35);
  wall.specularColor = Color3.Black();
  for (let i = -4; i < 4; i++) {
    for (const offset of [2.1, 5.1]) {
      const strip = MeshBuilder.CreateBox('wall', { width: 0.6, height: 3.6, depth: 0.4 }, scene);
      const x = i * 7.2 + offset;
      const slope = Matrix.Identity();
      slope.setRowFromFloats(0, 1, grade, 0, 0);
      strip.setPreTransformMatrix(slope);
      strip.position.set(x, 1.8 + grade * x, -0.2);
      strip.material = wall;
      strip.receiveShadows = true;
      fixtures.push(strip);
    }
  }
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
  eye.fov = 1.12;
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
    units: 8,
    triangles,
    kitTriangles,
    draws,
    kitDraws,
    materials: materials.size,
    counts: Object.fromEntries([...groups].map(([k, v]) => [k, v.length])),
  };
};

globalThis.shoot = (x, distance, degrees, y = 1.55, z = 0, height = 1.55) => {
  const angle = (degrees * Math.PI) / 180;
  const px = x + distance * Math.sin(angle);
  eye.position.set(px, height + px * grade, z + distance * Math.cos(angle));
  eye.setTarget(new Vector3(x, y + grade * x, z));
  frame();
  return canvas.toDataURL('image/jpeg', 0.94);
};
globalThis.passBy = (step) => {
  const x = -16 + step * 0.4;
  eye.position.set(x, 1.28 + grade * x, 5.7);
  eye.setTarget(new Vector3(x + 2.6, 1.2 + grade * (x + 2.6), 0));
  frame();
  return canvas.toDataURL('image/jpeg', 0.94);
};
