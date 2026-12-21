// Both renderers use the same route, fixed resolution and cumulative layers.
import { facades } from './facades.js';
import { street } from './street.js';
import { lighting } from './lighting.js';
import { effects } from './effects.js';
import { sectors } from './sectors.js';
import { stages } from './stages.mjs';
import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { decodeCity, fetchWithProgress } from '../data.js';

// Solano López centreline samples (east, north, height) from props.network.
// The last 22 metres are reserved for the look target at the finish.
const route = new THREE.CatmullRomCurve3(
  [
    [52.47, 0.11, 10.67],
    [34.35, 24.48, 12.2],
    [17.62, 49.88, 13.64],
    [1.57, 68.06, 14.34],
    [-16.45, 92.31, 15.02],
    [-34.42, 116.59, 15.56],
    [-62, 153.6, 15.44],
    [-79.95, 177.76, 14.83],
    [-97.92, 201.6, 14.22],
    [-115.96, 226.08, 13.47],
    [-134.02, 250.23, 12.63],
    [-152.05, 274.41, 11.84],
    [-171.36, 300.11, 11.41],
    [-189.15, 324.35, 11.86],
    [-207.13, 348.43, 12.37],
  ].map(([x, y, z]) => new THREE.Vector3(x, z, -y))
);
const target = new THREE.Vector3();
export function setPose(camera, seconds) {
  const u = THREE.MathUtils.clamp(seconds / 30, 0, 1) * 0.95;
  route.getPointAt(u, camera.position);
  route.getPointAt(u + 0.05, target);
  camera.position.y += 3.1;
  target.y += 1.6;
  camera.lookAt(target);
}

function mesh(scene, name, geometry, options) {
  geometry.computeVertexNormals();
  const object = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial(options));
  object.name = name;
  scene.add(object);
}

function terrain({ grid, arrays, size }) {
  const { nx, ny, cell, sink } = grid;
  const g = new THREE.PlaneGeometry((nx - 1) * cell, (ny - 1) * cell, nx - 1, ny - 1);
  g.rotateX(-Math.PI / 2);
  const { position, uv } = g.attributes;
  for (let i = 0; i < position.count; ++i) {
    position.setY(i, arrays.height[i] - (arrays.flags[i] & 1 ? sink : 0));
    uv.setXY(i, 0.5 + position.getX(i) / size[0], 0.5 - position.getZ(i) / size[1]);
  }
  return g;
}

function layer(city, key, scale) {
  const a = city.arrays;
  const positions = a[key === 'road_concrete' ? 'road_pos' : key + '_pos'];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions.slice(), 3));
  const indices = a[key + '_idx'];
  // Don't pin the whole decoded city buffer behind a small index view.
  if (indices) g.setIndex(new THREE.BufferAttribute(indices.slice(), 1));
  const vertices = g.attributes.position;
  if (key === 'wall' || key === 'mark') {
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3 * vertices.count), 3));
  }
  if (scale || key === 'roof' || key === 'wall') {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(2 * vertices.count), 2));
  }
  const { color, uv } = g.attributes;
  for (let i = 0; i < vertices.count; ++i) {
    const x = vertices.getX(i),
      y = vertices.getY(i),
      z = vertices.getZ(i);
    if (scale) uv.setXY(i, x / scale, y / scale);
    if (key === 'roof') uv.setXY(i, 0.5 + x / city.size[0], 0.5 + y / city.size[1]);
    if (key === 'wall') {
      const b = city.buildings[a.wall_bld[i]];
      uv.setXY(i, a.wall_u[i] / 3.6, (z - b[0]) / (b[9] || 3.1));
      color.setXYZ(i, b[6] ?? 0.8, b[7] ?? 0.76, b[8] ?? 0.7);
      if (z < b[0] + 0.05) vertices.setZ(i, b[0] - 1.5);
    }
    if (key === 'mark') {
      if (a.mark_col[i]) color.setXYZ(i, 0.92, 0.72, 0.15);
      else color.setXYZ(i, 0.86, 0.86, 0.84);
    }
  }
  return g.rotateX(-Math.PI / 2);
}

// One repeatable bay for the reduced materials test, independent of GLSL/TSL.
function bayMap() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#faf9f5';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#978d80';
  ctx.fillRect(0, 0, 128, 4);
  ctx.fillStyle = '#47484b';
  ctx.fillRect(24, 22, 80, 70);
  const glass = ctx.createLinearGradient(0, 25, 0, 87);
  glass.addColorStop(0, '#304352');
  glass.addColorStop(1, '#829fae');
  ctx.fillStyle = glass;
  ctx.fillRect(28, 26, 34, 62);
  ctx.fillRect(66, 26, 34, 62);
  ctx.fillStyle = '#bbb5a9';
  ctx.fillRect(21, 92, 86, 5);
  return new THREE.CanvasTexture(canvas);
}

function grove(scene, trees) {
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.12, 0.24, 1, 6),
    new THREE.MeshStandardMaterial({ color: 0x735542 }),
    trees.length
  );
  const crowns = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshStandardMaterial({ color: 0x51763a }),
    trees.length
  );
  trunks.name = 'trunks';
  crowns.name = 'crowns';
  const m = new THREE.Matrix4();
  trees.forEach(([x, y, z, h, r], i) => {
    trunks.setMatrixAt(i, m.makeScale(1, h * 0.7, 1).setPosition(x, z + h * 0.35, -y));
    crowns.setMatrixAt(i, m.makeScale(r, h * 0.32, r).setPosition(x, z + h * 0.68, -y));
  });
  scene.add(trunks, crowns);
}

export function populate(scene, city, trees, maps) {
  scene.background = new THREE.Color(0xb5d4ed);
  scene.fog = new THREE.FogExp2(0xc8dae3, 0.0045);
  const sun = new THREE.DirectionalLight(0xffefd7, 2.6);
  sun.position.set(5, 8, 2);
  scene.add(new THREE.HemisphereLight(0xe6f3ff, 0xffe3c7, 1.95), sun);
  mesh(scene, 'terrain', terrain(city), { map: maps.ortho });
  mesh(scene, 'roof', layer(city, 'roof'), { map: maps.ortho, side: THREE.DoubleSide });
  mesh(scene, 'wall', layer(city, 'wall'), { map: maps.bay, vertexColors: true, side: THREE.DoubleSide });
  for (const [key, map, scale] of [
    ['road', maps.asphalt, 3],
    ['road_concrete', maps.concrete, 2.4],
    ['sidewalk', maps.tiles, 1.85],
  ])
    mesh(scene, key, layer(city, key, scale), {
      map,
      color: key === 'road_concrete' ? 0xb8cfe8 : 0xd2dceb,
      side: THREE.DoubleSide,
    });
  mesh(scene, 'curb', layer(city, 'curb'), { color: 0xaaa7a2, side: THREE.DoubleSide });
  mesh(scene, 'mark', layer(city, 'mark'), {
    vertexColors: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  grove(scene, trees);
}

export async function createScene({ canvas, backend, stage = 'A', signal, onProgress = () => {}, prepare }) {
  const level = stages.findIndex(([id]) => id === stage);
  if (level < 0) throw Error('Etapa desconocida');
  const options = { canvas, antialias: false, alpha: false };
  if (backend !== 'webgl' && backend !== 'webgpu') throw Error('Motor desconocido.');
  if (backend === 'webgpu' && !globalThis.navigator?.gpu)
    throw Error('WebGPU no disponible en este navegador.');
  const renderer = backend === 'webgpu' ? new WebGPURenderer(options) : new THREE.WebGLRenderer(options);
  const scene = new THREE.Scene();
  const maps = {};
  const layers = [];
  async function dispose() {
    for (const layer of layers.reverse()) layer.dispose?.();
    const resources = new Set(Object.values(maps));
    scene.traverse((o) => {
      if (o.isInstancedMesh) resources.add(o);
      if (o.geometry) resources.add(o.geometry);
      if (!o.material) return;
      for (const m of [o.material].flat()) {
        resources.add(m);
        if (m.map) resources.add(m.map);
      }
    });
    scene.clear();
    for (const obj of resources) obj.dispose();
    await renderer.dispose();
  }

  try {
    if (backend === 'webgpu') {
      await renderer.init();
      // Three can transparently fall back to WebGL 2, invalidating the A/B.
      if (!renderer.backend.isWebGPUBackend)
        throw Error('WebGPU no disponible. Three.js intentó usar WebGL 2.');
    }
    signal?.throwIfAborted();
    renderer.setSize(canvas.width, canvas.height, false);
    const camera = new THREE.PerspectiveCamera(60, canvas.width / canvas.height, 0.3, 1200);
    const bytes = (name) => fetchWithProgress('./assets/' + name);
    const loader = new THREE.TextureLoader();
    const [manifest, encoded, props, ortho, asphalt, concrete, tiles] = await Promise.all([
      bytes('city.json'),
      fetchWithProgress('./assets/city.b64.txt', (f) => onProgress(Math.min(0.7, f * 0.7))),
      bytes('props.json'),
      loader.loadAsync('./assets/ortho.jpg'),
      ...['asphalt_02', 'gravel_concrete', 'concrete_tiles'].map((k) =>
        loader.loadAsync('./textures/' + k + '_diff_1k.jpg')
      ),
    ]);
    Object.assign(maps, { ortho, asphalt, concrete, tiles, bay: bayMap() });
    for (const map of Object.values(maps)) {
      map.colorSpace = THREE.SRGBColorSpace;
      if (map !== ortho) map.wrapS = map.wrapT = THREE.RepeatWrapping;
    }
    const decode = (b) => new TextDecoder().decode(b);
    onProgress(0.8);
    signal?.throwIfAborted();
    const city = decodeCity(JSON.parse(decode(manifest)), decode(encoded));
    const detail = JSON.parse(decode(props));
    prepare?.({ scene, city, camera });
    populate(scene, city, detail.trees, maps);
    setPose(camera, 0);
    const context = { scene, city, props: detail, maps, camera, renderer, backend };
    for (const install of [facades, street, lighting, effects, sectors].slice(0, level)) {
      const layer = (await install(context)) ?? {};
      layers.push(layer);
      signal?.throwIfAborted();
      layer.update?.(0);
    }
    await renderer.compileAsync(scene, camera);
    const draw = layers.find((layer) => layer.render) ?? renderer;
    const streaming = layers.find((layer) => layer.stats);
    onProgress(1);
    function render(seconds) {
      setPose(camera, seconds);
      for (const layer of layers) layer.update?.(seconds);
      if (draw === renderer) renderer.render(scene, camera);
      else draw.render(seconds);
    }
    return { render, dispose, renderer, scene, camera, backend, stats: () => streaming?.stats() };
  } catch (error) {
    await dispose().catch(() => {});
    throw error;
  }
}
