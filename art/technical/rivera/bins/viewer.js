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

const sites = [-3, 0, 2, 4];
const driveway = 1;
const carX = -4.2;
const binZ = 3.95;
function layout(clean) {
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
    put(clean && i === 0 ? 'clean' : j % 2 ? 'marked' : 'steel', x, -0.15, binZ);
    put(j % 2 ? 'worn' : 'basket', x + 1.27, 0, 2.4, Math.PI);
  }
  return groups;
}

async function references() {
  const car = await ImportMeshAsync('/models/sedan-street.glb', scene);
  const root = car.meshes[0];
  const wheel = car.meshes.find((m) => m.name === 'wheel');
  for (const side of [-1, 1])
    for (const axle of [-1, 1]) {
      const w = wheel.clone('tyre', root);
      w.position.set(axle * 1.3, 0.31, side * 0.78);
      w.rotationQuaternion = null;
      w.rotation.y = side === 1 ? 0 : Math.PI;
    }
  wheel.setEnabled(false);
  root.position.set(carX, -0.15, 4.38);
  const actor = await ImportMeshAsync('/characters/jacket-1.glb', scene);
  for (const clip of actor.animationGroups) {
    clip.stop();
    if (clip.name === 'walk') {
      clip.start(true);
      clip.pause();
      clip.goToFrame(clip.from + 0.32 * (clip.to - clip.from));
    }
  }
  actor.meshes[0].position.set(1.34, 0.005, 1.28);
  const walk = actor.animationGroups.find((g) => g.name === 'walk');
  const body = actor.meshes.filter((m) => m.skeleton && m.getTotalVertices());
  const tmp = new Vector3();
  let reach = 0;
  for (let i = 0; i < 16; i++) {
    walk.goToFrame(walk.from + ((walk.to - walk.from) * i) / 16);
    for (const m of body) {
      m.computeWorldMatrix(true);
      for (const bone of m.skeleton.bones) bone.getTransformNode()?.computeWorldMatrix(true);
      m.skeleton.prepare(true);
      const points = m.getPositionData(true);
      for (let k = 0; k < points.length; k += 3) {
        Vector3.TransformCoordinatesFromFloatsToRef(
          points[k],
          points[k + 1],
          points[k + 2],
          m.getWorldMatrix(),
          tmp
        );
        reach = Math.max(reach, Math.abs(tmp.z - 1.28));
      }
    }
  }
  walk.goToFrame(walk.from + 0.32 * (walk.to - walk.from));
  const { max, min } = root.getHierarchyBoundingVectors(true, (m) => m.isEnabled());
  const clearance = {
    reach,
    carMin: min.asArray(),
    carMax: max.asArray(),
    lane: 8.65 - max.z,
    parkingGap: -0.94 - max.x,
  };
  if (!(reach > 0 && reach + 0.1 < 0.5 && clearance.lane >= 3.1 && clearance.parkingGap > 0))
    throw Error(JSON.stringify(clearance));
  return { props: [root, actor.meshes[0]], clearance };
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

globalThis.prepare = async (lod, clean = false) => {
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
  const groups = layout(clean);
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
  const { props, clearance } = await references();
  const shadows = new ShadowGenerator(2048, sun);
  for (const root of props) shadows.addShadowCaster(root, true);
  shadows.usePercentageCloserFiltering = true;
  shadows.bias = 0.00005;
  shadows.normalBias = 0.005;
  shadows.setDarkness(0.23);
  for (const asset of assets) if (asset.material.alpha === 1) shadows.addShadowCaster(asset);
  await scene.whenReadyAsync();
  frame();
  shadows.getShadowMap().refreshRate = 0; // Fixed light and static casters.
  return {
    clearance,
    sites,
    triangles,
    kitTriangles,
    draws,
    kitDraws,
    materials: materials.size,
    counts: Object.fromEntries([...groups].map(([k, v]) => [k, v.length])),
  };
};

globalThis.shoot = (x, z, distance, degrees, height = 1.5, y = 0.59) => {
  const a = (degrees * Math.PI) / 180;
  eye.position.set(x + distance * Math.sin(a), height, z + distance * Math.cos(a));
  eye.setTarget(new Vector3(x, y, z));
  frame();
  return canvas.toDataURL('image/jpeg', 0.94);
};
globalThis.passBy = (i) => {
  const x = -8 + i * 0.3;
  eye.position.set(x, 1.2, 7.7);
  eye.setTarget(new Vector3(x + 1.9, 0.79, 3.8));
  frame();
  return canvas.toDataURL('image/jpeg', 0.94);
};
