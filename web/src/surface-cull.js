import * as THREE from 'three';
import { terrainLevels, terrainNearMeters } from './terrain-lod.js';

// Group triangles in world metres, keeping whole triangles and including
// their full bounds. These meshes never move and have a single material.
export function surfaceCells(geometry, span = 48) {
  const { array: p, count } = geometry.attributes.position;
  const source = geometry.index?.array;
  const cells = new Map();
  const buckets = new Array((source?.length ?? count) / 3);
  for (let t = 0; t < buckets.length; t++) {
    const i = t * 3,
      a = 3 * (source ? source[i] : i),
      b = 3 * (source ? source[i + 1] : i + 1),
      c = 3 * (source ? source[i + 2] : i + 2);
    const x = Math.floor((p[a] + p[b] + p[c]) / (3 * span)),
      z = Math.floor((p[a + 2] + p[b + 2] + p[c + 2]) / (3 * span));
    const id = x + 65536 * z;
    let cell = cells.get(id);
    if (!cell) {
      cell = { bounds: new THREE.Box3(), count: 0 };
      cells.set(id, cell);
    }
    const { min, max } = cell.bounds;
    min.x = Math.min(min.x, p[a], p[b], p[c]);
    min.y = Math.min(min.y, p[a + 1], p[b + 1], p[c + 1]);
    min.z = Math.min(min.z, p[a + 2], p[b + 2], p[c + 2]);
    max.x = Math.max(max.x, p[a], p[b], p[c]);
    max.y = Math.max(max.y, p[a + 1], p[b + 1], p[c + 1]);
    max.z = Math.max(max.z, p[a + 2], p[b + 2], p[c + 2]);
    buckets[t] = cell;
    cell.count += 3;
  }
  const Index = count > 65535 ? Uint32Array : Uint16Array;
  const all = new Index(buckets.length * 3);
  let offset = 0;
  for (const cell of cells.values()) {
    cell.bounds.expandByScalar(0.35);
    cell.indices = all.subarray(offset, offset + cell.count);
    cell.cursor = 0;
    offset += cell.count;
  }
  for (let t = 0; t < buckets.length; t++) {
    const cell = buckets[t],
      i = t * 3;
    for (let j = i; j < i + 3; j++) cell.indices[cell.cursor++] = source ? source[j] : j;
  }
  return { cells: [...cells.values()], all };
}

// Share immutable bins with the matching cube-probe mesh. Each pass
// still owns its draw range and buffer, even after the main index changes.
const bins = new WeakMap();

export function probeSurfaceCells(mesh) {
  const source = mesh.geometry;
  const copy = new THREE.BufferGeometry();
  for (const [key, attribute] of Object.entries(source.attributes)) copy.setAttribute(key, attribute);
  copy.setIndex(source.index);
  mesh.geometry = copy;
  if (bins.has(source)) bins.set(copy, bins.get(source));
  return cullSurface(mesh, true);
}

// Each quad of the 5.2 km peripheral ground is 40 m wide. Keep eight
// quads per side so a turn only tests 324 boxes instead of thousands.
// The urban grid and the collision height field retain their own spacing.
export function cullSurroundings(mesh) {
  if (globalThis.location?.search.includes('surfaceCull=0')) return mesh;
  return installSurface(mesh, 320);
}

export function cullTerrain(mesh, ground) {
  cullSurface(mesh);
  const data = bins.get(mesh.geometry);
  if (data && new URLSearchParams(globalThis.location?.search).get('terrainLod') === '1') {
    mesh.userData.terrainLod = terrainLevels(mesh.geometry, data.cells, ground);
  }
  return mesh;
}

// One bounded index buffer per surface. Keep recently used ranges for
// the main camera, cascades, GTAO and mirrors, including the parked drone.
// Selection is per pass, so an off-screen caster can still shade the road.
export function cullSurface(mesh, probe = false) {
  const g = mesh.geometry;
  if (!probe && (globalThis.location?.search.includes('surfaceCull=0') || g.attributes.position.count < 5000))
    return mesh;
  return installSurface(mesh, 48);
}

function installSurface(mesh, span) {
  const g = mesh.geometry;
  if (!bins.has(g)) bins.set(g, surfaceCells(g, span));
  const { cells, all } = bins.get(g);
  const index = new THREE.BufferAttribute(new all.constructor(all.length), 1).setUsage(
    THREE.DynamicDrawUsage
  );
  const visible = new Uint8Array(cells.length);
  const clip = new THREE.Matrix4(),
    frustum = new THREE.Frustum();
  // Normal and colour passes share the same clip matrix. Cache only
  // the last selection, so a shadow, mirror or cube face in between
  // always selects its own range. Camera identity alone is insufficient.
  const lastClip = new THREE.Matrix4();
  const eye = new THREE.Vector3();
  const ranges = [];
  let end = 0;
  function select(camera) {
    clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (g.index === index && clip.equals(lastClip)) return;
    lastClip.copy(clip);
    frustum.setFromProjectionMatrix(clip);
    let near = Infinity;
    if (mesh.userData.terrainLod && camera.isPerspectiveCamera) {
      eye.setFromMatrixPosition(camera.matrixWorld);
      // A zoomed view needs the original mesh farther from the viewer.
      near = terrainNearMeters * Math.max(1, camera.projectionMatrix.elements[5] / Math.sqrt(3));
    }
    let count = 0;
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      visible[i] = 0;
      if (!frustum.intersectsBox(cell.bounds)) continue;
      if (cell.far && cell.bounds.distanceToPoint(eye) > near) {
        visible[i] = 2;
        count += cell.far.length;
      } else {
        visible[i] = 1;
        count += cell.count;
      }
    }
    // Install lazily, after the reflection scene has captured the original
    // wall cuts. Never mutate the asset or a collision index.
    if (g.index !== index) g.setIndex(index);
    if (!count) {
      g.setDrawRange(0, 0);
      return;
    }
    for (const r of ranges) {
      if (count !== r.count || !visible.every((v, i) => v === r.mask[i])) continue;
      g.setDrawRange(r.start, count);
      return;
    }
    if (end + count > all.length) {
      ranges.length = 0;
      end = 0;
    }
    const start = end;
    for (let i = 0; i < cells.length; i++)
      if (visible[i]) {
        const source = visible[i] === 2 ? cells[i].far : cells[i].indices;
        index.array.set(source, end);
        end += source.length;
      }
    if (ranges.length >= 8) ranges.shift();
    ranges.push({ start, count, mask: visible.slice() });
    index.clearUpdateRanges();
    index.addUpdateRange(start, count);
    index.needsUpdate = true;
    g.setDrawRange(start, count);
  }
  mesh.onBeforeRender = (renderer, scene, camera) => select(camera);
  mesh.onBeforeShadow = (renderer, object, camera, shadow) => select(shadow);
  return mesh;
}
