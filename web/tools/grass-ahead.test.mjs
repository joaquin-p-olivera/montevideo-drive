import * as Geo from '../src/geometry/index.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Ground, decodeCity } from '../src/data.js';
import { vergeGrass, grassHeight } from '../src/verge-grass.js';

function patch(ground, ahead, green) {
  const pixels = new Uint8Array(4 * ground.w * ground.h);
  if (green) for (let i = 1; i < pixels.length; i += 4) pixels[i] = 120;
  const previous = globalThis.document;
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        drawImage() {},
        getImageData: () => ({ data: pixels }),
      }),
    }),
  };
  try {
    const grass = vergeGrass(ground, {}, [], ahead);
    return grass;
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
}

function meadow() {
  const n = 512;
  return new Ground({
    grid: { nx: n, ny: n, cell: 1, sink: 0.1 },
    size: [n, n],
    arrays: {
      height: new Float32Array(n * n).fill(5),
      flags: new Uint8Array(n * n),
      roof_top: new Float32Array(n * n),
    },
  });
}

test('one draw and bounded, nested densities on an unbroken field', () => {
  const { mesh, update, focus: focusPoint } = patch(meadow(), true, true);
  const eye = new Geo.Point(100, 8, -140);
  update(eye, new Geo.Point(1, 0, 0));
  assert.equal(mesh.instanceMatrix.count, 18000);
  assert.equal(mesh.count, 16232);
  assert.equal(mesh.geometry.attributes.position.count / 3, 14);
  assert.equal(mesh.geometry.attributes.grassReach.updateRanges[0].count, mesh.count);
  const r = mesh.geometry.attributes.grassReach.array.slice(0, mesh.count);
  assert.equal(r.filter((n) => n === 11).length, 616 * 12);
  assert.equal(r.filter((n) => n === 18).length, 1396 * 2);
  assert.equal(r.filter((n) => n === 28).length, 3024 * 2);
  const version = mesh.instanceMatrix.version;
  eye.x += 0.1;
  update(eye, new Geo.Point(1, 0, 0));
  assert.equal(mesh.instanceMatrix.version, version);
  assert.equal(focusPoint.x, eye.x + 10.5);
  update(new Geo.Point(100, 100, -140), new Geo.Point(0, -1, 0));
  assert.equal(mesh.count, 0);
});

test('cell crossings and turns never replace an uncollapsed root', () => {
  const { mesh, update, focus: focusPoint } = patch(meadow(), true, true);
  const eye = new Geo.Point(100, 8, -140);
  function snapshot(heading) {
    update(eye, new Geo.Point(Math.cos(heading), 0, Math.sin(heading)));
    const roots = new Map(),
      focus = focusPoint.clone();
    for (let i = 0; i < mesh.count; i++) {
      const root = new Geo.Point().fromArray(mesh.instanceMatrix.array, i * 16 + 12);
      const reach = mesh.geometry.attributes.grassReach.getX(i);
      roots.set(root.x + ',' + root.z, { root, reach });
    }
    return { roots, focus };
  }
  function check(a, b) {
    let shared = 0;
    for (const [key, { root, reach }] of a.roots) {
      if (b.roots.has(key)) {
        assert.equal(b.roots.get(key).reach, reach);
        shared++;
      } else assert.ok(root.distanceTo(b.focus) >= reach);
    }
    assert.ok(shared > 500);
  }
  const first = snapshot(0);
  eye.x += 3;
  const next = snapshot(0),
    turn = snapshot(Math.PI / 2);
  check(first, next);
  check(next, first);
  check(next, turn);
  check(turn, next);
});

test('Juana Pereyra mapped slope shows grass 15–24 m ahead while respecting paving', () => {
  const read = (name) => readFileSync(new URL('../public/assets/' + name, import.meta.url), 'utf8');
  const ground = new Ground(decodeCity(JSON.parse(read('city.json')), read('city.b64.txt')));
  // A black orthophoto isolates the real mapped lawn polygons and street flags.
  const eye = new Geo.Point(-236, ground.heightAt(-236, -233) + 3.2, 233);
  const heading = new Geo.Point(0.58, -0.17, -0.8).normalize();
  const distances = [];
  for (const ahead of [false, true]) {
    const { mesh, update, focus: focusPoint } = patch(ground, ahead, false);
    update(eye, heading);
    const focus = focusPoint ?? eye;
    let beyond = 0;
    for (let i = 0; i < mesh.count; i++) {
      const root = new Geo.Point().fromArray(mesh.instanceMatrix.array, i * 16 + 12);
      assert.notEqual(grassHeight(ground, root.x, -root.z), null);
      const range = mesh.geometry.attributes.grassReach?.getX(i) ?? 18;
      const depth = root.clone().sub(eye).dot(heading) - 8.5;
      if (root.distanceTo(focus) < range * 0.85 && depth > 15 && depth < 24) beyond++;
    }
    distances.push(beyond);
  }
  assert.equal(distances[0], 0);
  assert.ok(distances[1] > 250);
});
