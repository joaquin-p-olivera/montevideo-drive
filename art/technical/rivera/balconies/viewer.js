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
const styles = ['iron', 'glass', 'solid'];
let scene, eye;
const side = Math.PI / 2;
const span = 4.8;
const axis = 1.04;

function place(x, y, z, angle = 0) {
  const m = Matrix.RotationY(angle);
  m.setTranslationFromFloats(x, y, z);
  return m;
}

function layout(kind, style, grids) {
  const groups = new Map(),
    walls = [];
  const block = kind === 'block',
    isolated = kind === 'single',
    turn = kind === 'corner';
  const buildings = block ? 6 : 1,
    bays = isolated ? 1 : 2,
    floors = isolated ? 1 : 4;
  function put(key, m) {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  }
  function bay(x, y, z, rotation, finish, states, unit, planted) {
    const local = (dx, dz, angle = 0) =>
      place(
        x + Math.cos(rotation) * dx + Math.sin(rotation) * dz,
        y,
        z - Math.sin(rotation) * dx + Math.cos(rotation) * dz,
        rotation + angle
      );
    put(finish, local(0, 0));
    const drainIndex = (53 + y / 3 + unit * 2 + Math.round(Math.abs(x) / span)) % 4;
    put('drain', local(-1.8 + drainIndex * 1.2, 0));
    put('door-' + states[unit * 2], local(-1.2, 0));
    put('windows/aluminium-' + states[unit * 2 + 1], local(1.2, 0).multiply(Matrix.Translation(0, 0.9, 0)));
    walls.push({ x, y, z, rotation });
    if (planted) put('planter', local(1.78, 0.52, unit * 0.9));
  }
  for (let b = 0; b < buildings; b++) {
    const finish = block ? styles[b % 3] : style;
    const left = turn ? -2 * span : (b - buildings / 2) * bays * span;
    const right = left + bays * span;
    for (let row = 0; row < floors; row++) {
      const y = isolated ? 0 : 3 * (row + 1);
      const states = grids[b][row];
      for (let j = 0; j < bays; j++) {
        bay(left + (j + 0.5) * span, y, 0, 0, finish, states, j, isolated || states[j * 2 + 1] === 0);
        if (j) put('screen', place(left + j * span, y, 0));
      }
      const end = 'return-' + finish;
      put(end, place(left + 0.06, y, axis / 2, -side));
      if (!turn) put(end, place(right - 0.06, y, axis / 2, side));
      else {
        // Exterior corner. The two spans meet at the building line without overlapping decks.
        put('corner', place(0.55, y, 0));
        put(end, place(axis / 2, y, axis));
        put(end, place(axis, y, axis / 2, side));
        bay(0, y, -span / 2, side, finish, [states[4], states[0]], 0, states[4] === 1);
        put(end, place(axis / 2, y, -span + 0.06, Math.PI));
      }
    }
  }
  return { groups, walls };
}

function building(walls) {
  const parts = [];
  function add(x, y, z, w, h, d, rot) {
    const box = MeshBuilder.CreateBox('wall', { width: w, height: h, depth: d }, scene);
    box.rotation.y = rot;
    box.position.set(x, y, z);
    parts.push(box);
  }
  for (const { x, y, z, rotation: r } of walls) {
    const section = (offset, bottom, w, h) =>
      add(
        x + Math.cos(r) * offset - 0.13 * Math.sin(r),
        y + bottom + h / 2,
        z - Math.sin(r) * offset - 0.13 * Math.cos(r),
        w,
        h,
        0.26,
        r
      );
    section(-2.175, 0, 0.45, 2.3);
    section(0, 0, 0.9, 2.3);
    section(2.175, 0, 0.45, 2.3);
    section(1.2, 0, 1.5, 0.9);
    section(0, 2.3, span, 0.7);
    if (y === 3) section(0, -3, span, 3);
  }
  const shell = Mesh.MergeMeshes(parts, true, true);
  const mat = new StandardMaterial('Plaster', scene);
  mat.diffuseColor = new Color3(0.52, 0.45, 0.37);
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

globalThis.prepare = async ({ kind, style, lod, grids }) => {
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
  eye = new FreeCamera('eye', new Vector3(0, 7, kind === 'block' ? 40 : 16), scene);
  eye.minZ = 0.08;
  eye.fov = 1.08;
  eye.setTarget(new Vector3(0, kind === 'single' ? 1 : 7, 0));
  const { groups, walls } = layout(kind, style, grids);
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
      const window = key.startsWith('windows/');
      const material = (window ? 'window' : 'kit') + mesh.material.name;
      if (!materials.has(material)) materials.set(material, mesh.material);
      mesh.material = materials.get(material);
      mesh.thinInstanceSetBuffer('matrix', buffer, 16, true);
      mesh.receiveShadows = true;
      const count = (mesh.getTotalIndices() / 3) * placements.length;
      triangles += count;
      if (!window) {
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
  const shadows = new ShadowGenerator(kind === 'block' ? 1024 : 2048, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.bias = 0.00025;
  shadows.normalBias = 0.012;
  shadows.setDarkness(0.23);
  for (const asset of assets) if (asset.material.alpha === 1) shadows.addShadowCaster(asset);
  await scene.whenReadyAsync();
  frame();
  return {
    units: walls.length,
    triangles,
    kitTriangles,
    draws,
    kitDraws,
    materials: materials.size,
    counts: Object.fromEntries([...groups].map(([k, v]) => [k, v.length])),
  };
};

globalThis.shoot = (kind, distance, degrees, street = false) => {
  const single = kind === 'single',
    turn = kind === 'corner';
  const x = turn ? -0.4 : 0;
  const angle = (degrees * Math.PI) / 180;
  const targetY = single ? 0.97 : kind === 'block' ? 7 : distance < 7 ? 4.0 : 7.35;
  const eyeY = single ? 1.57 : street ? 1.6 : targetY;
  eye.position.set(x + distance * Math.sin(angle), eyeY, distance * Math.cos(angle));
  eye.setTarget(new Vector3(x, targetY, 0));
  frame();
  return canvas.toDataURL('image/jpeg', 0.94);
};

globalThis.walk = (distance) => {
  const x = -1.2;
  eye.position.set(x + distance * 0.6, 4.55, distance * 0.8);
  eye.setTarget(new Vector3(x, 4.55, 0));
  frame();
  return canvas.toDataURL('image/jpeg', 0.96);
};
