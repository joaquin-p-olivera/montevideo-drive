import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { decodeCity, Ground } from '../src/data.js';
import { buildSurroundings } from '../src/surroundings.js';
import { cullSurroundings } from '../src/surface-cull.js';

const asset = (path) => readFileSync(new URL('../public/assets/' + path, import.meta.url), 'utf8');
const city = decodeCity(JSON.parse(asset('city.json')), asset('city.b64.txt'));
const ground = new Ground(city);

test('the Solano to Rivera turn keeps every potentially visible peripheral triangle', (t) => {
  const mesh = cullSurroundings(buildSurroundings(city, ground));
  const g = mesh.geometry,
    source = g.index.array,
    p = g.attributes.position;
  const eye = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 6000);
  const frustum = new THREE.Frustum(),
    clip = new THREE.Matrix4();
  const box = new THREE.Box3(),
    point = new THREE.Vector3();
  // Source positions are unique on this regular indexed grid. A base-N
  // triangle ID also checks winding when a cell crosses a clipping plane.
  const key = (array, i) => (array[i] * p.count + array[i + 1]) * p.count + array[i + 2];
  const draw = () => mesh.onBeforeRender(null, null, eye);
  let total = 0;
  const frames = 61;
  for (let i = 0; i < frames; i++) {
    // Quarter circle from northbound Solano to eastbound Rivera, centred
    // on the shared intersection in props.network, in local east/north.
    const heading = Math.atan2(0.8, -0.6) - ((Math.PI / 2) * i) / (frames - 1);
    const x = -97.92 + 11.2 - 8 * Math.sin(heading);
    const y = 201.6 - 1.6 + 8 * Math.cos(heading);
    eye.position.set(x, ground.heightAt(x, y) + 3, -y);
    eye.lookAt(x + Math.cos(heading), eye.position.y - 0.085, -y - Math.sin(heading));
    eye.updateMatrixWorld();
    draw();
    const { start, count } = g.drawRange;
    total += count / 3;
    if (i % 10) continue;
    const active = new Set();
    for (let j = start; j < start + count; j += 3) active.add(key(g.index.array, j));
    assert.equal(active.size, count / 3);
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse));
    for (let j = 0; j < source.length; j += 3) {
      box.makeEmpty();
      for (let k = j; k < j + 3; k++) box.expandByPoint(point.fromBufferAttribute(p, source[k]));
      if (frustum.intersectsBox(box)) assert.ok(active.has(key(source, j)));
    }
  }
  const full = source.length / 3;
  t.diagnostic(
    JSON.stringify({ frames, full, mean: total / frames, reduction: 1 - total / (frames * full) })
  );
  assert.ok(total < frames * full * 0.4);

  // The normal pass immediately follows colour. A projection change must
  // invalidate the cache even if the same camera object stays in place.
  const checks = t.mock.method(THREE.Frustum.prototype, 'intersectsBox');
  const version = g.index.version;
  draw();
  assert.equal(checks.mock.callCount(), 0);
  assert.equal(g.index.version, version);
  eye.aspect = 0.5;
  eye.updateProjectionMatrix();
  draw();
  assert.ok(checks.mock.callCount() > 0);
});
