import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { StreamManager } from './streaming.mjs';
import { toRenderPosition } from './grid.mjs';

const status = document.querySelector('#status');
const output = document.querySelector('#position');
const buttons = document.querySelector('#tiles');
const params = new URLSearchParams(location.search);
const radius = params.has('radius') ? Number(params.get('radius')) : 80;
const url = new URL('./world.json', location.href);
let manager, renderer, scene, camera, origin, east, north, revision;
let altitude = 75;
let heading = 0; // north-facing
const keys = new Set();
const groups = new Set();
const canvasContainer = document.querySelector('#view');

function disposeTree(root) {
  root.removeFromParent();
  groups.delete(root);
  const geometries = new Set(),
    materials = new Set(),
    textures = new Set();
  root.traverse((obj) => {
    if (obj.geometry) geometries.add(obj.geometry);
    for (const material of [obj.material].flat().filter(Boolean)) {
      materials.add(material);
      for (const v of Object.values(material)) if (v?.isTexture) textures.add(v);
    }
  });
  for (const t of textures) t.dispose();
  for (const m of materials) m.dispose();
  for (const g of geometries) g.dispose();
}
function resize() {
  if (!renderer) return;
  renderer.setSize(canvasContainer.clientWidth, canvasContainer.clientHeight);
  camera.aspect = canvasContainer.clientWidth / Math.max(1, canvasContainer.clientHeight);
  camera.updateProjectionMatrix();
}
function positionCamera() {
  // Rebase the small regional scene when moving far from the render origin.
  if (Math.hypot(east - origin[0], north - origin[1]) > 1024) {
    origin = [east, north, 0];
    for (const group of groups) group.position.fromArray(toRenderPosition(...group.userData.origin, origin));
  }
  const p = toRenderPosition(east, north, altitude, origin);
  camera.position.fromArray(p);
  camera.lookAt(p[0] + Math.sin(heading) * 70, p[1] - 55, p[2] - Math.cos(heading) * 70);
  output.textContent =
    Math.round(east) + ' E · ' + Math.round(north) + ' N · ' + Math.round(altitude) + ' m Z';
}
function move(x, y, velocity = [0, 0]) {
  east = x;
  north = y;
  positionCamera();
  manager.update(east, north, velocity);
}
function show(s) {
  const ready =
    s.loaded.length === s.desired.length && s.pending.length === 0 && !Object.keys(s.errors).length;
  status.textContent = [
    s.missing ? 'Sin sector disponible en esta posición' : 'Sector: ' + s.owner,
    'Sectores activos: ' +
      s.active.length +
      ' · Capas: ' +
      s.loaded.length +
      '/' +
      s.desired.length +
      ' · Cargando: ' +
      s.pending.length,
    s.predicted.length ? 'Precarga por movimiento: ' + s.predicted.join(', ') : '',
    'GLB residentes/reservados: ' + (s.residentAndReservedBytes / 1048576).toFixed(2) + ' MiB',
    s.skipped.length ? 'Sectores fuera del presupuesto: ' + s.skipped.join(', ') : '',
    ...Object.entries(s.errors).map(([key, error]) => key + ': ' + error),
    ready ? 'Carga finalizada' : '',
  ]
    .filter(Boolean)
    .join('\n');
  for (const b of buttons.querySelectorAll('button[data-id]'))
    b.setAttribute('aria-pressed', String(s.active.includes(b.dataset.id)));
}

async function start() {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error('No se pudo leer el catálogo: HTTP ' + res.status);
  const catalog = await res.json();
  revision = catalog.revision;
  if (!catalog.tiles?.length) throw new Error('No hay sectores disponibles');
  renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: params.has('test') });
  renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0xa9c5d4);
  canvasContainer.append(renderer.domElement);
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xa9c5d4);
  camera = new THREE.PerspectiveCamera(55, 1, 0.5, 1800);
  scene.add(new THREE.HemisphereLight(0xe4f0fc, 0x7b806b, 2.0));
  const sun = new THREE.DirectionalLight(0xfff0d2, 2.1);
  sun.position.set(-100, 150, 80);
  scene.add(sun);
  const loader = new GLTFLoader();
  manager = new StreamManager(
    catalog,
    {
      async load(task, signal) {
        const assetUrl = new URL(task.asset.path, url);
        const r = await fetch(assetUrl, { signal });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const bytes = await r.arrayBuffer();
        if (bytes.byteLength !== task.asset.bytes) throw new Error('Tamaño inesperado');
        const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (x) =>
          x.toString(16).padStart(2, '0')
        ).join('');
        if (sha !== task.asset.sha256) throw new Error('Checksum incorrecto');
        signal.throwIfAborted();
        const gltf = await loader.parseAsync(bytes, '');
        const group = gltf.scene;
        group.name = task.key;
        group.userData.origin = task.tile.origin;
        if (task.layer === 'terrain')
          group.traverse((obj) => {
            if (obj.isMesh) obj.material.color.set(0x8f967e);
          });
        return group; // even if aborted during parse, the manager disposes the stale result.
      },
      attach(group) {
        group.position.fromArray(toRenderPosition(...group.userData.origin, origin));
        scene.add(group);
        groups.add(group);
      },
      visibility(group, task) {
        if (task.layer !== 'buildings') return;
        const filter = task.ids === null ? null : new Set(task.ids);
        // Our regional GLBs use named top-level nodes for each building.
        for (const node of group.children)
          node.visible = !filter || filter.has(node.userData.name || node.name);
      },
      dispose: disposeTree,
      change: show,
    },
    { radius }
  );
  const first = catalog.tiles[0];
  origin = [...first.origin];
  for (const tile of catalog.tiles) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.id = tile.id;
    b.textContent = tile.id;
    b.addEventListener('click', () =>
      move((tile.bounds[0] + tile.bounds[2]) / 2, (tile.bounds[1] + tile.bounds[3]) / 2)
    );
    buttons.append(b);
  }
  document.querySelector('#retry').addEventListener('click', () => manager.retry());
  document
    .querySelector('#away')
    .addEventListener('click', () => move(first.bounds[0] - 2500, first.bounds[1] - 2500));
  window.addEventListener('resize', resize);
  window.addEventListener('keydown', (event) => {
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowLeft', 'ArrowRight'].includes(event.code)) {
      keys.add(event.code);
      event.preventDefault();
    }
  });
  window.addEventListener('keyup', (event) => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());
  window.addEventListener('pagehide', () => {
    manager.close();
    renderer.dispose();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });
  resize();
  move((first.bounds[0] + first.bounds[2]) / 2, (first.bounds[1] + first.bounds[3]) / 2);
  document.querySelector('#revision').textContent = revision.slice(0, 12);
  let prev = performance.now(),
    wasMoving = false;
  function frame(now) {
    const delta = Math.min((now - prev) / 1000, 0.1);
    prev = now;
    const f = Number(keys.has('KeyW')) - Number(keys.has('KeyS'));
    const s = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
    heading += (Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft'))) * delta;
    altitude = Math.max(
      25,
      Math.min(300, altitude + (Number(keys.has('KeyE')) - Number(keys.has('KeyQ'))) * delta * 45)
    );
    if (f || s) {
      const vx = (Math.sin(heading) * f + Math.cos(heading) * s) * 65;
      const vy = (Math.cos(heading) * f - Math.sin(heading) * s) * 65;
      move(east + vx * delta, north + vy * delta, [vx, vy]);
      wasMoving = true;
    } else {
      if (wasMoving) move(east, north);
      else positionCamera();
      wasMoving = false;
    }
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  if (params.has('test'))
    window.regionalLab = {
      move,
      snapshot: () => ({
        ...manager.snapshot(),
        worldPosition: [east, north, altitude],
        renderOrigin: [...origin],
        cameraRenderPosition: camera.position.toArray(),
        layerTransforms: Object.fromEntries(
          [...groups].map((g) => [
            g.name,
            {
              origin: g.userData.origin,
              position: g.position.toArray(),
            },
          ])
        ),
        geometries: renderer.info.memory.geometries,
        triangles: renderer.info.render.triangles,
        drawCalls: renderer.info.render.calls,
        visibleBuildingIds: [...groups]
          .filter((g) => g.name.endsWith('/buildings'))
          .flatMap((g) => g.children.filter((n) => n.visible).map((n) => n.userData.name || n.name)),
      }),
      retry: () => manager.retry(),
      close: () => manager.close(),
      revision,
      catalog,
    };
}
start().catch((error) => {
  status.textContent = 'Error: ' + error.message;
  console.error(error);
});
