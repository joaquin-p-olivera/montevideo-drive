import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { cullTerrain, probeSurfaceCells, surfaceCells } from '../src/surface-cull.js';
import { terrainLevels } from '../src/terrain-lod.js';

function fixture() {
  const nx = 90,
    ny = 90,
    size = nx * ny;
  const flags = new Uint8Array(size);
  const pos = new Float32Array(3 * size),
    coast = new Uint8Array(2 * size);
  const paved = new Float32Array(size),
    index = [];
  for (let z = 0; z < ny; z++)
    for (let x = 0; x < nx; x++) {
      const i = x + z * nx;
      // Coast, road edge, an isolated sharp rise and a cut building foundation.
      const y = z < 6 ? 0.2 : i === 35 + nx * 35 ? 10.12 : 10 + 0.01 * Math.sin(x + z);
      pos.set([2 * x - 89, y, 2 * z - 89], 3 * i);
      if (x < 15) coast[2 * i] = 255;
      if (x > 51) paved[i] = 1;
      if (z > 65) flags[i] = 1;
      if (x + 1 === nx || z + 1 === ny || (x >= 16 && x < 25 && z >= 40 && z < 50)) continue;
      index.push(i, i + nx, i + 1, i + 1, i + nx, i + nx + 1);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('aCoast', new THREE.BufferAttribute(coast, 2, true));
  geometry.setAttribute('aPaved', new THREE.BufferAttribute(paved, 1));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return { geometry, ground: { nx, flags } };
}

// Internal edges cancel in opposite directions. The remaining oriented
// perimeter must be identical even at holes and partial culling cells.
function perimeter(index, nx) {
  const edges = new Set();
  function edge(a, b) {
    if (!edges.delete(b + ':' + a)) edges.add(a + ':' + b);
  }
  for (let j = 0; j < index.length; j += 3) {
    const a = index[j],
      b = index[j + 1],
      c = index[j + 2];
    const z = (i) => Math.floor(i / nx);
    assert.ok((z(b) - z(a)) * ((c % nx) - (a % nx)) > (z(c) - z(a)) * ((b % nx) - (a % nx)));
    edge(a, b);
    edge(b, c);
    edge(c, a);
  }
  return edges;
}

test('terrain LOD retains edges, holes, mapped coast, steep detail and material boundaries', () => {
  const { geometry, ground } = fixture();
  const { nx } = ground;
  const { cells } = surfaceCells(geometry);
  const original = geometry.index.array.slice(),
    flags = ground.flags.slice();
  const positions = geometry.attributes.position.array.slice();
  const stats = terrainLevels(geometry, cells, ground);
  assert.ok(stats.farTriangles < stats.totalTriangles * 0.85);
  for (const { indices, far } of cells) {
    if (!far) continue;
    assert.deepEqual(perimeter(far, nx), perimeter(indices, nx));
    // The three long edges of every new central triangle cross the
    // original spokes at their midpoints. Also sample the removed vertex.
    const h = (i) => positions[i * 3 + 1];
    for (let j = 0; j < far.length; j += 3) {
      const n = far[j],
        sw = far[j + 1],
        e = far[j + 2];
      if (sw - n !== 2 * nx - 1 || e - n !== nx + 1) continue;
      const i = n + nx;
      assert.ok(Math.abs((h(n) + h(sw) + h(e)) / 3 - h(i)) <= 0.04);
      for (const [a, b, v] of [
        [n, sw, i - 1],
        [sw, e, i + nx],
        [e, n, i + 1 - nx],
      ]) {
        assert.ok(Math.abs((h(a) + h(b)) / 2 - (h(i) + h(v)) / 2) <= 0.04);
      }
    }
    const remaining = new Set(far);
    for (const i of indices) {
      const x = i % nx,
        z = Math.floor(i / nx);
      if (x <= 15 || z <= 6 || x === 51 || x === 52 || z === 65 || z === 66 || i === 35 + nx * 35)
        assert.ok(remaining.has(i));
    }
  }
  assert.deepEqual(geometry.index.array, original);
  assert.deepEqual(geometry.attributes.position.array, positions);
  assert.deepEqual(ground.flags, flags);
});

test('terrain LOD is opt-in and selects full detail again after a far pass', (t) => {
  const saved = globalThis.location;
  t.after(() => {
    if (saved) globalThis.location = saved;
    else delete globalThis.location;
  });
  const { geometry, ground } = fixture();
  const source = geometry.index.count;
  const eye = new THREE.PerspectiveCamera(100, 1, 0.1, 1000);
  eye.up.set(0, 0, -1);
  const draw = (mesh, height) => {
    eye.position.set(0, height, 0);
    eye.lookAt(0, 0, 0);
    eye.updateMatrixWorld();
    mesh.onBeforeRender(null, null, eye);
    const g = mesh.geometry;
    return g.index.array.slice(g.drawRange.start, g.drawRange.start + g.drawRange.count);
  };
  globalThis.location = { search: '' };
  const full = cullTerrain(new THREE.Mesh(geometry.clone()), ground);
  assert.equal(draw(full, 450).length, source);
  globalThis.location.search = '?terrainLod=1';
  const mesh = cullTerrain(new THREE.Mesh(geometry), ground);
  const near = draw(mesh, 100);
  assert.equal(near.length, source);
  assert.deepEqual(near, draw(full, 100));
  const far = draw(mesh, 450);
  assert.equal(far.length, 3 * mesh.userData.terrainLod.farTriangles);
  assert.ok(far.length < near.length);
  const mixed = draw(mesh, 169);
  assert.ok(mixed.length > far.length && mixed.length < near.length);
  assert.deepEqual(perimeter(mixed, ground.nx), perimeter(near, ground.nx));
  const probe = probeSurfaceCells(mesh.clone());
  assert.deepEqual(draw(probe, 450), far);
  assert.notEqual(probe.geometry.index, geometry.index);
  assert.deepEqual(draw(mesh, 100), near);
  assert.deepEqual(draw(mesh, 450), far);
});
