import layouts from './layout.json';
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

const sites = [-10.8, 0, 10.8];
function layout() {
  const groups = new Map();
  function put(key, x, z = 0, y = 0) {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(Matrix.Translation(x, y, z));
  }
  sites.forEach((x, i) => {
    put('sidewalks/plain', x - 3.6);
    put('sidewalks/patch', x);
    put('sidewalks/drive', x + 3.6);
    put('entrances/' + ['bronze', 'timber', 'grille'][i], x - 1.8, -3.6);
    put('garages/' + ['shutter', 'wood', 'gate'][i], x + 3.6, -3.6);
    for (const dx of [-4.2, 0.6])
      put('windows/' + ['aluminium', 'wood', 'iron'][i] + '-1', x + dx, -3.6, 1.03);

    const level = 4.06 + i * 0.32;
    for (const [key, dx, z] of layouts[i]) put(key, x + dx, z, level);
    for (let j = 0; j < 6; j++) {
      for (const z of [-3.5, -10.9]) put('parapet', x - 4.5 + j * 1.8, z, level);
    }
    for (const side of [-1, 1]) {
      for (let j = 0; j < 4; j++) {
        const m = Matrix.RotationY((side * Math.PI) / 2);
        m.setTranslationFromFloats(x + side * 5.3, level, -4.5 - j * 1.8);
        groups.get('parapet').push(m);
      }
    }
    put('gardens/hedge', x - 4.17, -1.31 - i * 0.35);
    put('gardens/geranium', x + 0.56, -2.94);
    put('gardens/fern', x - 0.63, -1.45);
    put('gardens/rosette', x + 1.13, -0.97);
  });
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
  const plaster = new DynamicTexture('stucco', 512, scene, true);
  const brush = plaster.getContext();
  for (let i = 0; i < pixels.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const v = 225 + (seed >>> 27);
    pixels.data.set([v, v, v, 255], i);
  }
  brush.putImageData(pixels, 0, 0);
  plaster.update();

  function part(x, y, z, width, height, depth, color) {
    const m = MeshBuilder.CreateBox('context', { width, height, depth }, scene);
    m.position.set(x, y + height / 2, z);
    const mat = new PBRMaterial('finish', scene);
    mat.metallic = 0;
    mat.albedoTexture = plaster;
    mat.albedoColor = Color3.FromHexString(color).toLinearSpace();
    m.material = mat;
    m.receiveShadows = true;
    fixtures.push(m);
  }
  sites.forEach((x, i) => {
    const tint = ['#ded2b9', '#e6bd90', '#c5cfc7'][i];
    for (const dx of [-4.2, 0.6]) {
      const a = x + dx;
      for (const side of [-1, 1]) part(a + side * 0.975, 1.03, -3.72, 0.45, 1.4, 0.24, tint);
      part(a, 0, -3.72, 2.4, 1.03, 0.24, tint);
      part(a, 2.43, -3.72, 2.4, 1.17, 0.24, tint);
      part(a, 0, -3.586, 2.4, 0.29, 0.028, '#918673');
      part(a, -0.1, -1.8, 2.4, 0.1, 3.6, '#848354');
    }
    part(x - 1.8, -0.1, -1.8, 2.4, 0.1, 3.6, '#b4afa3');
    part(x + 3.6, -0.1, -1.8, 3.6, 0.1, 3.6, '#99948a');
    const top = 3.93 + i * 0.32;
    part(x, 3.6, -7.2, 10.8, top - 3.6, 7.2, tint);
    part(x, top, -7.2, 10.8, 0.13, 7.6, '#d9d1bf');
    part(x, 3.55, -3.53, 10.8, 0.12, 0.15, '#ebe1cb');
    part(x, 0, -10.7, 10.8, 3.6, 0.2, tint);
    if (i !== 1) part(x + (i === 0 ? -5.34 : 5.34), 0, -7.2, 0.12, 3.6, 7.19, tint);
  });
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
  eye = new FreeCamera('eye', new Vector3(0, 7, 46), scene);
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
        mesh.name = 'roof-' + key;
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
  for (const m of assets) if (m.material.name !== 'Shell' || !m.name.startsWith('roof-')) m.setEnabled(false);
  engine._drawCalls.fetchNewFrame();
  frame();
  const measuredKit = engine._drawCalls.current;
  for (const m of [...assets, ...shell]) m.setEnabled(true);
  const shadows = new ShadowGenerator(2048, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.bias = 0.00005;
  shadows.normalBias = 0.005;
  shadows.setDarkness(0.23);
  for (const asset of assets) if (asset.material.alpha === 1) shadows.addShadowCaster(asset);
  for (const m of shell.slice(1)) if (m.position.y > 0) shadows.addShadowCaster(m);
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
    measuredKit,
    materials: materials.size,
    counts: Object.fromEntries([...groups].map(([k, v]) => [k, v.length])),
  };
};
