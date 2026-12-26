/* global URLSearchParams,location,document,window,performance */
import { promenade } from '../v3/promenade.mjs';
import {
  Engine,
  Scene,
  ArcRotateCamera,
  Vector3,
  Texture,
  Color4,
  Color3,
  DirectionalLight,
  HemisphericLight,
  MeshBuilder,
  StandardMaterial,
  DynamicTexture,
  ShadowGenerator,
  SceneInstrumentation,
  ImportMeshAsync,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF/index.js';
import { hz } from '../v3/path.mjs';
import { actor, bake } from '../v3/movement.mjs';
import { scale } from '../v2/motion.mjs';
import people from '../population/people.json';
import pages from './pages.json';
import { shared, load } from './loader.mjs';
const q = new URLSearchParams(location.search);
const canvas = document.querySelector('canvas');
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
const scene = new Scene(engine);
scene.useRightHandedSystem = true;
scene.clearColor = new Color4(0.68, 0.77, 0.81, 1);
const sky = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
sky.intensity = 1.05;
sky.groundColor = new Color3(0.55, 0.49, 0.45);
const sun = new DirectionalLight('sun', new Vector3(-0.67, -1, 0.44), scene);
sun.intensity = 1.9;
sun.shadowMinZ = -12;
sun.shadowMaxZ = 12;
const shadows = new ShadowGenerator(1024, sun);
shadows.bias = 0.0001;
shadows.usePercentageCloserFiltering = true;
const ground = MeshBuilder.CreateGround('floor', { width: 120, height: 60 }, scene);
ground.receiveShadows = true;
const mat = new StandardMaterial('slabs', scene);
const tile = new DynamicTexture('pavement', 256, scene, true);
const ctx = tile.getContext();
ctx.fillStyle = '#898884';
ctx.fillRect(0, 0, 256, 256);
ctx.fillStyle = '#656663';
ctx.fillRect(126, 0, 4, 256);
ctx.fillRect(0, 126, 256, 4);
tile.update();
tile.uScale = 200;
tile.vScale = 100;
mat.diffuseTexture = tile;
mat.diffuseColor = new Color3(0.68, 0.68, 0.68);
mat.specularColor = Color3.Black();
ground.material = mat;
const base = q.has('base');
const page = pages[Number(q.get('page') || 0)];
const materials = base ? null : shared(scene, page);
const camera = new ArcRotateCamera('walk', 1.4, 1.36, 6.8, new Vector3(0, 0.89, 0), scene);
camera.minZ = 0.04;
promenade(scene);
const castMembers = [];
const metrics = [];
const switches = [];
const cycle = 8;
for (const [id, p] of people.entries()) {
  const entry = page.actors[id];
  const style = p.styles[entry.style];
  const { model, update } = base
    ? {
        model: await ImportMeshAsync(style.model, scene, {
          pluginOptions: { gltf: { animationStartMode: 0 } },
        }),
        update: () => 0,
      }
    : await load(scene, entry, materials);
  const root = model.meshes[0];
  const meshes = model.meshes.filter((m) => m.skeleton);
  if (
    model.skeletons[0].bones.length !== 80 ||
    (meshes.length !== entry.parts && !base) ||
    (base && meshes.length !== style.materials)
  )
    throw Error(p.key + ' rig');
  if (base && style.texture) {
    const material = meshes.find((m) => m.material.name === 'body' || meshes.length === 1).material;
    const replacement = new Texture('../population/' + style.texture, scene, false, false);
    replacement.gammaSpace = true;
    const original = material.albedoTexture;
    material.albedoTexture = replacement;
    original.dispose();
  }
  for (const m of meshes) shadows.addShadowCaster(m);
  const female = p.key.startsWith('f');
  const person = actor(model, female, true, people.indexOf(p));
  const ratio = p.height / p.bind / (female ? 1 : scale);
  root.scaling.scaleInPlace(ratio);
  // Evaluate V3 in its native metres, then scale the entire pose and correction.
  const lane = ((id % 2) - 0.5) * 1.35;
  const offset = (id - 3.5) * 0.97 + lane * 0.22;
  const path = Array.from({ length: cycle * hz + 1 }, (_, j) => {
    const t = j / hz;
    const angle = t * 0.72 + id * 1.67;
    const d = 1.28 * t + 0.18 * Math.sin(angle);
    const speed = 1.28 + 0.18 * 0.72 * Math.cos(angle);
    return {
      seconds: t + id * 0.75,
      speed: speed / ratio,
      travel: d / ratio + person.length * (1 + id * 0.31),
      x: d / ratio,
      z: 0,
      yaw: 0,
      blend: 1,
      anticipation: 0,
    };
  });
  // The long toe on f08 brushes the ground during swing. Do not
  // anchor a swinging shoe when it overtakes the planted foot.
  let previous;
  const contact = {
    points(state) {
      const points = person.points(state);
      if (previous)
        for (const [k, point] of points.entries()) {
          if (point[0] - previous[k][0] > (0.5 * state.speed) / hz) point[1] = Infinity;
        }
      previous = points;
      return points;
    },
  };
  const { offsets, peak, mean, radius } = bake(p.key === 'f08' ? contact : person, path, true);
  metrics.push({
    key: p.key,
    style: style.name,
    peak: peak * ratio,
    mean: mean * ratio,
    radius: radius * ratio,
    stride: person.length * ratio,
  });

  switches.push({ root, meshes, update });
  castMembers.push((t) => {
    const j = Math.min(path.length - 2, Math.floor(t * hz));
    const mix = (a, b) => a + (b - a) * (t * hz - j);
    const state = {};
    for (const key in path[j]) state[key] = mix(path[j][key], path[j + 1][key]);
    person.pose(state);
    person.place(state, ...offsets[j].map((v, k) => mix(v, offsets[j + 1][k])));
    root.position.scaleInPlace(ratio);
    root.position.x += offset;
    root.position.z += lane;
  });
}
const stats = new SceneInstrumentation(scene);
const title = document.querySelector('header');
const select = document.querySelector('select');
const focus = document.querySelector('#person');
for (const [id, p] of people.entries()) {
  const option = document.createElement('option');
  option.textContent = p.name;
  option.value = id;
  focus.appendChild(option);
}
function sample(t, distance, who = -1, forced, portrait = false) {
  castMembers.forEach((fn) => fn(t));
  const solo = who >= 0;
  camera.alpha = solo ? 0.12 + 0.4 * Math.sin(t * 1.4) : 1.4;
  camera.beta = solo ? 1.49 : 1.36;
  camera.radius = solo ? (portrait ? 1.17 : 3) : distance;
  camera.fov = solo ? 0.82 : 2 * Math.atan(2.36 / distance);
  if (solo) {
    const p = switches[who].root.position;
    camera.target.set(p.x, portrait ? people[who].height - 0.34 : 0.89, p.z);
  } else camera.target.set(t * 1.28 + 0.39, 0.89, 0);
  camera.getViewMatrix(true);
  const levels = [0, 0, 0];
  let triangles = 0;
  for (const [i, { root, meshes, update }] of switches.entries()) {
    root.setEnabled(!solo || who === i);
    if (!root.isEnabled()) continue;
    const lod = update(Vector3.Distance(camera.position, root.position), forced);
    levels[lod]++;
    const count = meshes.reduce((sum, m) => sum + m.getTotalIndices() / 3, 0);
    if (count !== page.actors[i].triangles[lod]) throw Error('Index mismatch ' + i + ' ' + lod + ' ' + count);
    triangles += count;
  }
  scene.render();
  const draws = stats.drawCallsCounter.current;
  const label =
    (base ? '#420' : 'LOD   ' + levels.join(' / ')) +
    '    ·    ' +
    triangles +
    ' tri    ·    ' +
    draws +
    ' llamadas';
  title.textContent = label;
  return { triangles, draws, levels, label };
}
const button = document.querySelector('button');
let paused = false,
  time = 0;
button.onclick = () => {
  paused = !paused;
  button.textContent = paused ? 'Reproducir' : 'Pausa';
};
await scene.whenReadyAsync();
sample(0, 6.8);
window.sample = sample;
window.resizeCanvas = (w, h) => engine.setSize(w, h);
window.metrics = metrics;
window.materialCount = new Set(switches.flatMap((s) => s.meshes.map((m) => m.material))).size;
window.textureSizes = () =>
  engine.getLoadedTexturesCache().map((tex) => [tex.width, tex.height, tex.generateMipMaps]);
let last = performance.now();
if (!q.has('fixed'))
  engine.runRenderLoop(() => {
    const now = performance.now();
    if (!paused) time = (time + (now - last) / 1000) % cycle;
    last = now;
    sample(
      time,
      select.value === 'auto' ? 6.8 + 11.6 * (1 - Math.cos((time * Math.PI) / 4)) : Number(select.value),
      Number(focus.value)
    );
  });
window.addEventListener('resize', () => engine.resize());
