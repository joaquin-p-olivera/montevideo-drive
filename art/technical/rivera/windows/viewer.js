import {
  Engine,
  Scene,
  FreeCamera,
  Vector3,
  Matrix,
  Color3,
  Color4,
  HemisphericLight,
  DirectionalLight,
  ImportMeshAsync,
  MeshBuilder,
  Mesh,
  StandardMaterial,
  DynamicTexture,
  Texture,
  VertexBuffer,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';

const engine = new Engine(globalThis.document.querySelector('canvas'), true, { preserveDrawingBuffer: true });
engine.displayLoadingUI = () => {};
const families = ['aluminium', 'wood', 'iron'];

// Independent per opening. Changing the traversal or LOD cannot reshuffle the blinds.
function stateFor(building, row, col) {
  let value = 53;
  for (const coordinate of [building, row, col]) {
    value = Math.imul(value ^ coordinate, 0x45d9f3b);
    value ^= value >>> 16;
  }
  return (value >>> 0) % 3;
}

// Generate the complete grid before batching so culling cannot change neighbours.
function facadeStates(building) {
  const grid = [];
  for (let row = 0; row < 4; row++) {
    const line = [];
    for (let col = 0; col < 5; col++) {
      let value = stateFor(building, row, col);
      const banned = new Set();
      if (col >= 2 && line[col - 1] === line[col - 2]) banned.add(line[col - 1]);
      if (row >= 2 && grid[row - 1][col] === grid[row - 2][col]) banned.add(grid[row - 1][col]);
      while (banned.has(value)) value = (value + 1) % 3;
      line.push(value);
    }
    grid.push(line);
  }
  // Break a repeated column with a single change, preferring the highest floor.
  const repeated = (line) =>
    line.some((value, i) => i >= 2 && value === line[i - 1] && value === line[i - 2]);
  const column = (col) => grid.map((line) => line[col]);
  const seen = new Set();
  for (let col = 0; col < grid[0].length; col++) {
    if (seen.has(column(col).join())) {
      search: for (let row = grid.length - 1; row >= 0; row--) {
        const original = grid[row][col];
        for (const step of [1, 2]) {
          grid[row][col] = (original + step) % 3;
          const candidate = column(col);
          if (!seen.has(candidate.join()) && !repeated(grid[row]) && !repeated(candidate)) break search;
        }
        grid[row][col] = original;
      }
    }
    seen.add(column(col).join());
  }
  return grid;
}

// Test fixture only. Project a seeded render finish and runoff below each sill.
function plaster(scene) {
  const texture = new DynamicTexture('plaster', 512, scene, true);
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  const context = texture.getContext();
  const pixels = context.createImageData(512, 512);
  let seed = 53;
  const noise = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296 - 0.5;
  for (let i = 0; i < 512; i++) {
    const x = Math.abs(i / 512 - 0.5) * 2.4;
    const drip = (0.7 + noise() * 0.6) * Math.exp(-Math.abs(x - 0.73) * 21);
    for (let j = 0; j < 512; j++) {
      const y = (1 - j / 512) * 3;
      const dirt =
        y < 0.9 && x < 0.79
          ? 1 - 0.43 * Math.exp((y - 0.9) * 19) - 0.33 * drip * Math.exp((y - 0.9) * 3.5)
          : 1;
      const shade = (1 - 0.19 * Math.exp((y - 3) * 11)) * dirt + noise() * 0.09;
      pixels.data.set([153 * shade, 143 * shade, 126 * shade, 255], 4 * (j * 512 + i));
    }
  }
  context.putImageData(pixels, 0, 0);
  texture.update();
  return texture;
}

function wall(scene, slots) {
  const blocks = [];
  const add = (x, y, z, width, height, depth) => {
    const part = MeshBuilder.CreateBox('wall', { width, height, depth }, scene);
    part.position.set(x, y, z);
    blocks.push(part);
  };
  for (const { x, y } of slots) {
    for (const side of [-1, 1]) add(x + side * 0.975, y + 0.7, -0.16, 0.45, 1.4, 0.32);
    add(x, y - 0.483, -0.16, 2.4, 0.834, 0.32);
    for (const side of [-1, 1]) add(x + side * 0.993, y - 0.033, -0.16, 0.414, 0.066, 0.32);
    add(x, y + 1.75, -0.16, 2.4, 0.7, 0.32);
    add(x, y + 2, -0.02, 2.4, 0.09, 0.16);
  }
  const mesh = Mesh.MergeMeshes(blocks, true, true);
  const finish = new StandardMaterial('Render', scene);
  finish.diffuseTexture = plaster(scene);
  const uv = mesh.getVerticesData(VertexBuffer.UVKind);
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
  const origin = slots[0].x;
  for (let i = 0; i < pos.length / 3; i++) {
    uv[2 * i] = (pos[3 * i] - origin + pos[3 * i + 2]) / 2.4 + 0.5;
    uv[2 * i + 1] = (pos[3 * i + 1] + pos[3 * i + 2]) / 3;
  }
  mesh.setVerticesData(VertexBuffer.UVKind, uv);
  finish.specularColor = Color3.Black();
  mesh.material = finish;
  return mesh;
}

globalThis.capture = async ({ lod, layout, distance, angle, family, state }) => {
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  scene.clearColor = new Color4(0.58, 0.69, 0.75, 1);
  const sun = new DirectionalLight('sun', new Vector3(-0.75, -0.9, -0.63), scene);
  sun.intensity = 1.85;
  const sky = new HemisphericLight('sky', new Vector3(0, 1, 0.45), scene);
  sky.intensity = 0.92;
  sky.groundColor.set(0.48, 0.42, 0.37);
  const single = layout === 'detail';
  const gallery = layout === 'gallery';
  const cols = single ? 1 : gallery ? 3 : layout === 'block' ? 30 : 5;
  const rows = single ? 1 : gallery ? 3 : 4;
  const grids = Array.from({ length: Math.ceil(cols / 5) }, (_, i) => facadeStates(i));
  const slots = [],
    groups = new Map();
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const building = Math.floor(col / 5);
      const style = single ? family : gallery ? families[col] : families[building % 3];
      const drop = single ? state : gallery ? row : grids[building][row][col % 5];
      const name = style + '-' + drop + '-' + lod + '.glb';
      const x = (col - (cols - 1) / 2) * 2.4;
      const y = row * 3 + 0.9;
      slots.push({ x, y });
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(Matrix.Translation(x, y, 0));
    }
  }
  const targetY = single || layout === 'approach' ? 1.6 : rows * 1.5;
  const rad = (angle * Math.PI) / 180;
  const camera = new FreeCamera(
    'eye',
    new Vector3(distance * Math.sin(rad), targetY, distance * Math.cos(rad)),
    scene
  );
  camera.setTarget(new Vector3(0, targetY, 0));
  camera.fov = single ? 0.68 : 1;
  camera.minZ = 0.1;
  const fixture = wall(scene, slots);
  const materials = new Map();
  let triangles = 0;
  for (const [name, placements] of groups) {
    const { meshes } = await ImportMeshAsync('/' + name, scene);
    const buffer = new Float32Array(16 * placements.length);
    placements.forEach((m, i) => m.copyToArray(buffer, 16 * i));
    for (const mesh of meshes.filter((m) => m.getTotalIndices())) {
      const key = mesh.material.alpha < 1 ? 'glass' : 'shell';
      if (!materials.has(key)) materials.set(key, mesh.material);
      mesh.material = materials.get(key);
      mesh.thinInstanceSetBuffer('matrix', buffer, 16, true);
      triangles += (mesh.getTotalIndices() / 3) * placements.length;
    }
  }
  await scene.whenReadyAsync();
  const frame = () => {
    engine.beginFrame();
    scene.render();
    engine.endFrame();
  };
  frame();
  fixture.setEnabled(false);
  engine._drawCalls.fetchNewFrame();
  frame();
  const draws = engine._drawCalls.current;
  fixture.setEnabled(true);
  frame();
  const stats = {
    windows: slots.length,
    states: single || gallery ? undefined : grids,
    groups: Object.fromEntries([...groups].map(([k, v]) => [k, v.length])),
    materials: materials.size,
    triangles,
    draws,
  };
  if (layout === 'approach' && distance === 40) {
    const crop = globalThis.document.createElement('canvas');
    crop.width = 640;
    crop.height = 400;
    const context = crop.getContext('2d');
    stats.frames = [];
    for (let index = 0; index <= 24; index++) {
      camera.position.x = (index - 12) / 12;
      frame();
      context.drawImage(engine.getRenderingCanvas(), 640, 240, 640, 400, 0, 0, 640, 400);
      stats.frames.push(crop.toDataURL('image/png'));
    }
    camera.position.x = 0;
    frame();
  }
  scene.dispose();
  return stats;
};
globalThis.renderer = engine.getGlInfo().renderer;
