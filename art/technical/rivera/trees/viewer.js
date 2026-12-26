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
const scene = new Scene(engine);
scene.useRightHandedSystem = true;
scene.clearColor = new Color4(0.64, 0.77, 0.85, 1);
const sun = new DirectionalLight('sun', new Vector3(-0.67, -1, -0.48), scene);
sun.intensity = 2.1;
const sky = new HemisphericLight('sky', new Vector3(0.1, 1, 0.22), scene);
sky.intensity = 1.16;
sky.groundColor.set(0.44, 0.43, 0.36);
const eye = new FreeCamera('eye', new Vector3(0, 1.6, 15), scene);
eye.minZ = 0.1;
const shadows = new ShadowGenerator(1024, sun);
shadows.usePercentageCloserFiltering = true;
shadows.bias = 0.0005;
shadows.normalBias = 0.018;
shadows.setDarkness(0.28);

function fixture() {
  const groups = new Map();
  function box(x, y, z, w, h, d, hex) {
    const part = MeshBuilder.CreateBox('mock', { width: w, height: h, depth: d }, scene);
    part.position.set(x, y, z);
    if (!groups.has(hex)) groups.set(hex, []);
    groups.get(hex).push(part);
  }
  box(0, -0.14, -1, 160, 0.26, 9, '#948d7e');
  box(0, -0.22, 35, 320, 0.18, 120, '#605e59');
  box(0, -0.12, 3.53, 160, 0.22, 0.18, '#b6ae9e');
  for (let i = -5; i <= 5; i++) {
    const x = i * 9;
    if (i === 0) box(x, -0.005, 0, 1.55, 0.013, 1.55, '#52412e');
    for (let k = -2; k <= 2; k++) box(x + k * 1.8, 0, -1, 0.017, 0.005, 8.8, '#6f695e');
  }
  const ground = [];
  for (let b = -7; b <= 7; b++) {
    const x = b * 13 + 5;
    const height = b === 0 ? 8.6 : 11.6;
    box(x, height * 0.5, -7, 13, height, 4, b % 2 ? '#b5a891' : '#bdac92');
    box(x, height, -4.95, 13, 0.24, 0.44, '#c9bcaa');
    for (let y = 1.6; y < height; y += 3) {
      for (let i = -2; i <= 2; i++) {
        const cx = x + i * 2.5;
        box(cx, y, -4.93, 1.52, 1.55, 0.15, '#394349');
        box(cx, y - 0.79, -4.85, 1.72, 0.08, 0.26, '#c9bcaa');
        box(cx, y, -4.84, 0.05, 1.55, 0.05, '#8e8472');
      }
    }
  }
  for (const [hex, parts] of groups) {
    const mesh = Mesh.MergeMeshes(parts, true, true);
    const mat = new StandardMaterial('review', scene);
    mat.diffuseColor = Color3.FromHexString(hex).scale(0.43);
    mat.specularColor = Color3.Black();
    mesh.material = mat;
    mesh.receiveShadows = true;
    ground.push(mesh);
  }
  return ground;
}
const ground = fixture();
const materials = new Map();
const models = new Map();
const ids = [273, 297, 172];
globalThis.loadTrees = async () => {
  for (const id of ids)
    for (let lod = 0; lod < 3; lod++) {
      const { meshes } = await ImportMeshAsync('/tree-' + id + '-' + lod + '.glb', scene);
      const parts = meshes.filter((m) => m.getTotalIndices());
      for (const mesh of parts) {
        const key = mesh.material.name;
        if (!materials.has(key)) materials.set(key, mesh.material);
        mesh.material = materials.get(key);
        mesh.setEnabled(false);
      }
      models.set(id + '-' + lod, parts);
    }
};
function frame() {
  engine.beginFrame();
  scene.render();
  engine.endFrame();
}
globalThis.view = async (id, lod, dist, angle, street = false, block = false) => {
  scene.shadowsEnabled = false;
  for (const mesh of ground) mesh.setEnabled(false);
  shadows.getShadowMap().renderList = [];
  for (const list of models.values()) for (const m of list) m.setEnabled(false);
  let triangles = 0;
  for (const tree of block ? ids : [id]) {
    const instances = [];
    if (block) {
      for (let j = -5; j <= 5; j++) {
        if (ids[(j + 6) % 3] === tree) {
          const matrix = Matrix.RotationY(j * 2.4);
          matrix.setTranslationFromFloats(9 * j, 0, 0);
          instances.push(...matrix.asArray());
        }
      }
    } else instances.push(...Matrix.Identity().asArray());
    for (const m of models.get(tree + '-' + lod)) {
      m.setEnabled(true);
      m.thinInstanceSetBuffer('matrix', new Float32Array(instances), 16, true);
      triangles += ((m.getTotalIndices() / 3) * instances.length) / 16;
      shadows.addShadowCaster(m);
    }
  }
  const radians = (angle * Math.PI) / 180;
  eye.position.set(dist * Math.sin(radians), 1.6, dist * Math.cos(radians));
  eye.setTarget(new Vector3(0, dist === 3 ? 2.7 : id === 172 ? 6.2 : 4.8, 0));
  eye.fov = block ? 1.05 : street && id === 172 ? 1.04 : 0.94;
  await scene.whenReadyAsync();
  frame();
  engine._drawCalls.fetchNewFrame();
  frame();
  const draws = engine._drawCalls.current;
  if (street) {
    for (const m of ground) m.setEnabled(true);
    scene.shadowsEnabled = true;
    await scene.whenReadyAsync();
    frame();
    frame();
  }
  return { triangles, draws, materials: materials.size };
};

// Coordinates from the 15 m reference crop, in half-resolution pixels.
const marks = {
  273: [
    [264, 348],
    [278, 233],
    [380, 168],
  ],
  297: [
    [269, 351],
    [265, 235],
    [257, 142],
  ],
  172: [
    [265, 349],
    [262, 105],
    [148, 151],
  ],
};
globalThis.annotate = (id) => {
  const crop = globalThis.document.createElement('canvas');
  crop.width = 1080;
  crop.height = 1080;
  const ctx = crop.getContext('2d');
  ctx.drawImage(canvas, -420, 0);
  ctx.scale(2, 2);
  ctx.textAlign = 'center';
  ctx.font = 'bold 13px sans-serif';
  marks[id].forEach(([x, y], index) => {
    ctx.beginPath();
    ctx.arc(x, y, 13, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#14262b';
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#ffdd76';
    ctx.stroke();
    ctx.fillStyle = '#14262b';
    ctx.fillRect(x + 13, y - 9, 18, 18);
    ctx.fillStyle = '#ffdd76';
    ctx.fillText(['H', '1', '2'][index], x + 22, y + 5);
  });
  return crop.toDataURL('image/jpeg', 0.94);
};
globalThis.motion = (id, distance, lod) => {
  const list = [];
  for (let level = 0; level < 3; level++) {
    for (const mesh of models.get(id + '-' + level)) {
      mesh.setEnabled(level === lod);
      if (level === lod) list.push(mesh);
    }
  }
  shadows.getShadowMap().renderList = list;
  const radians = (distance - 15) * 0.013 + 0.22;
  eye.position.set(distance * Math.sin(radians), 1.6, distance * Math.cos(radians));
  eye.setTarget(new Vector3(0, id === 172 ? 6.2 : 4.8, 0));
  frame();
  return canvas.toDataURL('image/jpeg', 0.955);
};
