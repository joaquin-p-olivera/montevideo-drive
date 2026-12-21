import assert from 'node:assert/strict';
import * as THREE from 'three';
import { cullSurface, probeSurfaceCells, surfaceCells } from '../src/surface-cull.js';

const g = new THREE.BufferGeometry();
const vertices = [],
  source = [];
for (let i = 0; i < 3000; i++) {
  const x = i % 2 === 0 ? 125 : -125;
  vertices.push(x, 0, -10, x + 1, 1, -10, x + 2, 0, -10);
  if (i !== 4) source.push(i * 3, i * 3 + 2, i * 3 + 1);
}
// Long triangle reaches the central frustum despite an off-screen centroid.
vertices.push(-3, 0, -10, 118, 1, -10, 138, 0, -10);
source.push(9000, 9001, 9002);
g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
g.setIndex(source);
const original = g.index.array;
const { cells, all } = surfaceCells(g);
assert.ok(cells.length >= 3);
assert.equal(all.length, source.length);
const mesh = cullSurface(new THREE.Mesh(g, new THREE.MeshStandardMaterial()));
const eye = new THREE.PerspectiveCamera(64, 1, 0.1, 100);
const sun = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 150);
const active = () => g.index.array.slice(g.drawRange.start, g.drawRange.start + g.drawRange.count);
function look(x) {
  eye.position.x = x;
  eye.updateMatrixWorld();
  mesh.onBeforeRender(null, null, eye);
  return active();
}
assert.deepEqual([...look(0)], [9000, 9001, 9002]);
const right = look(125),
  version = g.index.version;
assert.equal(right.length, 1499 * 3 + 3);
assert.ok(!right.includes(12));
assert.deepEqual(look(125), right);
assert.equal(g.index.version, version);
sun.position.x = -125;
sun.updateMatrixWorld();
mesh.onBeforeShadow(null, mesh, eye, sun);
assert.equal(active().length, 4500);
assert.deepEqual([...active().slice(0, 3)], [3, 5, 4]);
assert.equal(look(450).length, 0);
assert.deepEqual(look(125), right);
assert.deepEqual([...original], source);
// The main buffer no longer contains the original stream. Probe views
// still access every cell, including ones excluded by the main camera.
const probe = probeSurfaceCells(mesh.clone());
probe.onBeforeRender(null, null, sun);
assert.equal(probe.geometry.drawRange.count, 4500);
assert.notEqual(probe.geometry.index, g.index);
assert.deepEqual(active(), right);
assert.equal(probe.geometry.attributes.position, g.attributes.position);
g.setIndex(null);
assert.equal(surfaceCells(g).all.length, vertices.length / 3);
console.log('Camera, shadow, index cuts, winding, buffer reuse and conservative bounds OK');
