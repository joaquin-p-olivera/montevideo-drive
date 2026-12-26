import {
  Engine,
  SpotLight,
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

const sites = [-4, -2, 0, 3];
const driveway = 1;
const poleZ = 2.58;
function layout() {
  const groups = new Map();
  function put(key, x, y, z = 0, angle = 0) {
    if (!groups.has(key)) groups.set(key, []);
    const m = Matrix.RotationY(angle);
    m.setTranslationFromFloats(x, y, z);
    groups.get(key).push(m);
  }
  for (let i = -5; i < 5; i++) {
    const x = i * 3.6;
    put(i === driveway ? 'sidewalks/drive' : 'sidewalks/plain', x, 0);
    put(i === driveway ? 'garages/wood' : 'entrances/bronze', x, 0);
    put('windows/aluminium-' + ((i + 6) % 3), x, 4.5);
    const j = sites.indexOf(i);
    if (j < 0) continue;
    put(j % 2 ? 'classic' : 'arc', x, 0, poleZ, -Math.PI / 2);
  }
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
  for (let i = -5; i < 5; i++) {
    const x = i * 3.6;
    if (i !== driveway) for (const side of [-1, 1]) panel(x + side * 1.5, 0, 0.6, 3.6);
    panel(x, 3.6, 3.6, 0.9);
    for (const side of [-1, 1]) panel(x + side * 1.275, 4.5, 1.05, 1.4);
    panel(x, 5.9, 3.6, 0.7);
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
  const paving = [];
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
      if (family === 'sidewalks') paving.push(mesh);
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
  const lens = materials.get('kitOptic');
  const warm = Color3.FromHexString('#ffe0b8').toLinearSpace();
  // Preview pools only. The game has its own baked light map.
  const pools = [0, -7.2].map((x) => {
    const light = new SpotLight(
      'preview',
      new Vector3(x, 8.38, poleZ + 1.8),
      new Vector3(0, -1, 0),
      1.55,
      2,
      scene
    );
    light.diffuse = warm;
    light.range = 17;
    light.intensity = 0;
    return light;
  });
  await scene.whenReadyAsync();
  globalThis.shoot = (x, z, d, a, h, y, night = false, fov = 0.88, grade = 0) => {
    // Support test on the road plane, isolated from the flat sidewalk modules.
    for (const mesh of paving) mesh.setEnabled(!grade);
    const ground = shell[0];
    ground.rotation.x = Math.atan(grade);
    ground.position.y = grade ? grade * (poleZ + 0.196) : -0.15;
    eye.position.set(x + d * Math.sin(a), h, z + d * Math.cos(a));
    eye.fov = fov;
    eye.setTarget(new Vector3(x, y, z));
    sun.intensity = night ? 0 : 2.03;
    sky.intensity = night ? 0.29 : 1.03;
    sky.diffuse = night ? new Color3(0.42, 0.55, 0.86) : Color3.White();
    lens.emissiveColor = warm.scale(night ? 3 : 0);
    for (const pool of pools) pool.intensity = night ? 215 : 0;
    scene.clearColor = night ? new Color4(0.08, 0.13, 0.23, 1) : new Color4(0.65, 0.77, 0.83, 1);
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
