import test from 'node:test';
import assert from 'node:assert/strict';
import { effects17, effectFlags } from '../src/corridor/effects17.js';

test('S17 A/B flags never read a missing depth, normal or temporal buffer', () => {
  const options = (skip) => effectFlags(new URLSearchParams({ skip }));
  const full = {
    ao: true,
    probe: true,
    aa: true,
    ssr: true,
    bounce: true,
    taa: false,
    detail: true,
    grade: true,
  };
  assert.deepEqual(options(''), full);
  assert.deepEqual(options('reflections'), { ...full, ssr: false, probe: false });
  assert.deepEqual(options('light'), { ...full, bounce: false });
  assert.deepEqual(options('ao'), { ...full, ao: false, bounce: false, ssr: false, taa: false });
  assert.deepEqual(options('aa,grade'), { ...full, aa: false, taa: false, detail: false, grade: false });
  assert.deepEqual(options('detail'), { ...full, detail: false });
});
test('the corridor enables the selected Babylon stages and records the scene submission', async () => {
  const scene = {},
    camera = {},
    calls = [];
  const renderer = { effects: (f) => calls.push(f), render: (root, view) => calls.push([root, view]) };
  const layer = await effects17({
    renderer,
    scene,
    camera,
    measure: (_, fn) => fn(),
    params: new URLSearchParams('skip=aa'),
  });
  layer.render();
  assert.equal(calls[0].aa, false);
  assert.deepEqual(calls[1], [scene, camera]);
});
