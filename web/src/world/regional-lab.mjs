import {
  Engine,
  Scene,
  FreeCamera,
  Vector3,
  Color3,
  Color4,
  DirectionalLight,
  HemisphericLight,
  LoadAssetContainerAsync,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF/index.js';
import { solanoLookup } from './regional-solano.mjs';
import { labExit } from './regional-lab-exit.mjs';
import { StreamManager } from './streaming.mjs';
import { loadNearIndex, loadGroups } from './regional-near.mjs';
import { toRenderPosition } from './grid.mjs';

const status = document.querySelector('#status');
const output = document.querySelector('#position');
const buttons = document.querySelector('#tiles');
const params = new URLSearchParams(location.search);
const radius = params.has('radius') ? Number(params.get('radius')) : 80;
const url = new URL('./world.json', location.href);
let solano;
let manager, renderer, scene, camera, origin, east, north, revision;
let altitude = 75;
let heading = 0; // north-facing
const keys = new Set();
const groups = new Set();
const canvasContainer = document.querySelector('#view');

function disposeTree(root) {
  groups.delete(root);
  root.container.dispose();
}
function refreshShell(id) {
  // Hide the original only after every member of the replacement group is attached.
  const replacement = [...groups].some((g) => g.name === id + '/near/shell.glb');
  for (const g of groups) if (g.name === id + '/buildings') g.setEnabled(!replacement);
}
function resize() {
  renderer?.setSize(canvasContainer.clientWidth, canvasContainer.clientHeight);
}
function positionCamera() {
  // Rebase the small regional scene when moving far from the render origin.
  if (Math.hypot(east - origin[0], north - origin[1]) > 1024) {
    origin = [east, north, 0];
    for (const group of groups) group.position.fromArray(toRenderPosition(...group.metadata.origin, origin));
  }
  const p = toRenderPosition(east, north, altitude, origin);
  camera.position.fromArray(p);
  camera.setTarget(new Vector3(p[0] + Math.sin(heading) * 70, p[1] - 55, p[2] - Math.cos(heading) * 70));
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
    solano?.(s) ? 'Acceso de Solano · referencia 2D sin apoyo vertical verificado' : '',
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
  if (params.get('solano') === '1') {
    const packet = await fetch(new URL('./solano.json', url), { cache: 'no-cache' });
    if (!packet.ok) throw new Error('Referencia de Solano no disponible');
    solano = solanoLookup(catalog, await packet.json());
  }
  const near = params.has('near') ? await loadNearIndex(url, catalog, params.get('near')) : null;
  if (!catalog.tiles?.length) throw new Error('No hay sectores disponibles');
  const canvas = document.createElement('canvas');
  canvasContainer.append(canvas);
  renderer = new Engine(canvas, true, { preserveDrawingBuffer: params.has('test') });
  renderer.setHardwareScalingLevel(1 / Math.min(1.5, devicePixelRatio));
  scene = new Scene(renderer);
  scene.useRightHandedSystem = true;
  scene.clearColor = Color4.FromHexString('#a9c5d4ff');
  camera = new FreeCamera('regional observer', Vector3.Zero(), scene);
  camera.fov = (55 * Math.PI) / 180;
  camera.minZ = 0.5;
  camera.maxZ = 1800;
  const sky = new HemisphericLight('sky', Vector3.Up(), scene);
  sky.groundColor = Color3.FromHexString('#7b806b');
  sky.intensity = 1.25;
  const sun = new DirectionalLight('sun', new Vector3(100, -150, -80).normalize(), scene);
  sun.intensity = 1.8;
  manager = new StreamManager(
    catalog,
    {
      async load(task, signal) {
        return loadGroups(task, signal, async (asset, name) => {
          const r = await fetch(new URL(asset.path, url), { signal });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const bytes = await r.arrayBuffer();
          if (bytes.byteLength !== asset.bytes) throw new Error('Tamaño inesperado');
          const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (x) =>
            x.toString(16).padStart(2, '0')
          ).join('');
          if (sha !== asset.sha256) throw new Error('Checksum incorrecto');
          signal.throwIfAborted();
          const container = await LoadAssetContainerAsync(new Uint8Array(bytes), scene, {
            pluginExtension: '.glb',
          });
          const group = container.meshes[0];
          if (!group) {
            container.dispose();
            throw new Error('Empty regional model');
          }
          group.container = container;
          group.name = name;
          group.metadata = { origin: task.tile.origin };
          if (task.layer === 'terrain')
            for (const material of container.materials)
              material.albedoColor?.copyFrom(Color3.FromHexString('#8f967e'));
          return group;
        });
      },
      attach(resource) {
        for (const group of resource.groups) {
          group.position.fromArray(toRenderPosition(...group.metadata.origin, origin));
          group.container.addAllToScene();
          groups.add(group);
        }
        refreshShell(resource.owner);
      },
      visibility(resource, task) {
        if (task.layer !== 'buildings') return;
        const filter = task.ids === null ? null : new Set(task.ids);
        for (const node of resource.groups[0].getChildren())
          node.setEnabled(!filter || filter.has(node.name));
      },
      dispose(resource) {
        for (const group of resource.groups) disposeTree(group);
        refreshShell(resource.owner);
      },
      change: show,
    },
    { radius, near }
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
  const exit = labExit(catalog.tiles, radius);
  document.querySelector('#away').addEventListener('click', () => move(...exit));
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
    scene.render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  function diagnostics() {
    const snapshot = manager.snapshot();
    if (solano) snapshot.solano = solano(snapshot);
    return snapshot;
  }
  if (params.has('test'))
    window.regionalLab = {
      move,
      snapshot: () => ({
        ...diagnostics(),
        worldPosition: [east, north, altitude],
        renderOrigin: [...origin],
        cameraRenderPosition: camera.position.asArray(),
        layerTransforms: Object.fromEntries(
          [...groups].map((g) => [
            g.name,
            {
              origin: g.metadata.origin,
              position: g.position.asArray(),
            },
          ])
        ),
        hiddenShells: [...groups].filter((g) => !g.isEnabled()).map((g) => g.name),
        geometries: scene.getGeometries().length,
        triangles: scene.getActiveIndices() / 3,
        drawCalls: renderer._drawCalls.current,
        visibleBuildingIds: [...groups]
          .filter((g) => g.name.endsWith('/buildings'))
          .flatMap((g) =>
            g
              .getChildren()
              .filter((n) => n.isEnabled())
              .map((n) => n.name)
          ),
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
