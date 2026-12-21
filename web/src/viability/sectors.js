// Stage F streams *render geometry* from the existing local Buceo prop list.
// The source, templates and base city stay resident. This is not GLB/network IO.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { containerGeometry } from '../street-container.js';

const cellMeters = 128;
const maxCells = 9;
const bytesPerCell = 1024 * 1024;
const cell = (x) => Math.floor(x / cellMeters);
const key = (i, j) => i + ',' + j;

function lamp() {
  function painted(shape, hex) {
    const g = shape.toNonIndexed();
    g.deleteAttribute('uv');
    const rgb = new THREE.Color(hex);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  }
  return mergeGeometries([
    painted(new THREE.CylinderGeometry(0.07, 0.11, 8.5, 8).translate(0, 4.25, 0), 0x53575a),
    painted(new THREE.BoxGeometry(1.8, 0.08, 0.08).translate(0.9, 8.45, 0), 0x53575a),
    painted(new THREE.BoxGeometry(0.7, 0.14, 0.32).translate(1.8, 8.38, 0), 0x9fa3a6),
  ]);
}

// Bake each cell into one independently disposable, non-indexed mesh. Allocate
// exactly once per attribute. The original prop frame is east, north, up.
function buildCell(batch, id) {
  const geometry = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const array = new Float32Array(batch.vertices * 3);
    let offset = 0;
    for (const {
      shape,
      item: [x, y, z, angle],
    } of batch.items) {
      const source = shape.attributes[name].array;
      if (name === 'color') array.set(source, offset);
      else {
        const c = Math.cos(angle),
          s = Math.sin(angle);
        const translate = name === 'position';
        for (let i = 0; i < source.length; i += 3) {
          array[offset + i] = c * source[i] + s * source[i + 2] + (translate ? x : 0);
          array[offset + i + 1] = source[i + 1] + (translate ? z : 0);
          array[offset + i + 2] = -s * source[i] + c * source[i + 2] - (translate ? y : 0);
        }
      }
      offset += source.length;
    }
    geometry.setAttribute(name, new THREE.BufferAttribute(array, 3));
  }
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.64,
      metalness: 0.31,
    })
  );
  mesh.name = 'furniture/' + id;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export async function sectors({ scene, props, camera }) {
  const catalog = new Map(),
    active = new Map();
  const templates = [lamp(), containerGeometry()];
  for (const [shape, items] of [
    [templates[0], props.lamps],
    [templates[1], props.containers],
  ]) {
    for (const item of items) {
      const id = key(cell(item[0]), cell(item[1]));
      if (!catalog.has(id)) catalog.set(id, { items: [], vertices: 0 });
      const batch = catalog.get(id);
      batch.vertices += shape.attributes.position.count;
      batch.items.push({ shape, item });
    }
  }
  for (const batch of catalog.values()) {
    batch.bytes = batch.vertices * 3 * 3 * Float32Array.BYTES_PER_ELEMENT;
  }
  let east,
    north,
    last,
    closed = false;
  let loads = 0,
    unloads = 0,
    peakCells = 0,
    bytes = 0,
    peakBytes = 0,
    wraps = 0,
    skipped = 0;
  function release(id, mesh) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
    mesh.material.dispose();
    active.delete(id);
    bytes -= catalog.get(id).bytes;
    unloads++;
  }
  function update(t) {
    if (closed) return;
    if (t < last) wraps++;
    last = t;
    const x = cell(camera.position.x),
      y = cell(-camera.position.z);
    if (x === east && y === north) return;
    east = x;
    north = y;
    const wanted = new Set();
    for (let i = x - 1; i <= x + 1; i++) for (let j = y - 1; j <= y + 1; j++) wanted.add(key(i, j));
    // Drop outgoing resources first, including when teleporting between laps.
    for (const [id, mesh] of active) if (!wanted.has(id)) release(id, mesh);
    for (const id of wanted) {
      const batch = catalog.get(id);
      if (!batch || active.has(id)) continue;
      if (batch.bytes > bytesPerCell) {
        skipped++;
        continue;
      }
      const mesh = buildCell(batch, id);
      active.set(id, mesh);
      scene.add(mesh);
      bytes += batch.bytes;
      loads++;
    }
    peakCells = Math.max(peakCells, active.size);
    peakBytes = Math.max(peakBytes, bytes);
  }
  return {
    update,
    stats: () => ({
      scope: 'local-furniture',
      cellMeters,
      maxCells,
      byteLimit: maxCells * bytesPerCell,
      active: active.size,
      loads,
      unloads,
      peakCells,
      bytes,
      peakBytes,
      wraps,
      skipped,
    }),
    dispose() {
      if (closed) return;
      closed = true;
      for (const [id, mesh] of active) release(id, mesh);
      for (const template of templates) template.dispose();
      catalog.clear();
    },
  };
}
