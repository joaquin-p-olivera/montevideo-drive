import test from 'node:test';
import assert from 'node:assert/strict';
import { splitDense } from '../../src/babylon/spatial.js';
import { instanceView, extent } from '../../src/babylon/instance-view.js';
import { cone, hidden, wallFaces } from '../../src/babylon/occlusion.js';
import { recording } from '../../src/babylon/diagnostics.js';

test('dense batches preserve winding, index width and whole triangles on both sides', () => {
  const bounds = { left: 0, right: 80, top: 0, bottom: 1 };
  for (const Type of [Uint16Array, Uint32Array]) {
    const positions = [0, 0, 0, 1, 0, 0, 0, 1, 0, 80, 0, 0, 79, 0, 0, 80, 1, 0];
    const indices = Type.from({ length: 9000 }, (_, i) => (i + 3) % 6);
    const g = { positions, indices, kind: 'paint' };
    assert.equal(splitDense(g, bounds), 4500);
    for (let i = 0; i < indices.length; i++) {
      const offset = i < 4500 ? 0 : 3;
      assert.equal(indices[i], (i % 3) + offset);
    }
    assert.equal(splitDense({ ...g, kind: 'window' }, bounds), 0);
    positions[0] = 80;
    positions[9] = 0;
    assert.equal(splitDense(g, bounds), 0);
  }
});

test('rotated and scaled parts survive at the screen edge, in sunlight and in mirrors', () => {
  const view = instanceView();
  const plane = { normal: { x: 1, y: 0, z: 0 }, d: 0 };
  const bounds = extent([-1, -1, -4, 1, 1, 1]);
  const pose = [0, 0, -1, 0, 0, 1, 0, 0, 2, 0, 0, 0, -124, 15, -188, 1];
  const sun = [0.02, 0, 0, 0, 0, 0.02, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  view.begin([plane], sun);
  assert.equal(view.skip(pose, 0, bounds, false), false);
  pose[12] = -136;
  assert.equal(view.skip(pose, 0, bounds, true), false);
  assert.equal(view.skip(pose, 0, bounds, false), true);
  pose[12] = -200;
  assert.equal(view.skip(pose, 0, bounds, true), true);
  assert.deepEqual(view.stats(), { candidates: 4, rejected: 2, occluded: 0 });
  view.begin([{ ...plane, normal: { x: -1, y: 0, z: 0 } }], sun);
  assert.equal(view.skip(pose, 0, bounds, true), false);
  view.begin();
  assert.equal(view.skip(pose, 0, bounds, false), false);
});

test('a wall only occludes a box wholly behind a real opaque triangle in either winding', () => {
  const positions = [-20, -20, 10, 20, -20, 10, 0, 20, 10];
  const order = [0, 1, 2];
  for (const indices of [order, order.slice().reverse()]) {
    const [tri] = wallFaces({ positions, indices });
    assert.equal(cone(tri, { x: 0, y: 0, z: 10 }), null);
    const cones = [cone(tri, { x: 0, y: 0, z: 0 })];
    assert.equal(hidden(cones, 0, 0, 20, 1, 1, 1), true);
    assert.equal(hidden(cones, 0, 0, 11, 1, 1, 2), false);
    assert.equal(hidden(cones, 19, 0, 20, 2, 2, 2), false);
    assert.equal(hidden(cones, 30, 0, 20, 1, 1, 1), false);
  }
});

test('the pause report uses the preceding frame and excludes pre-recording uploads', () => {
  let step = 0;
  const run = recording(
    {
      gpu: () => null,
      calls: () => 1,
      frameWork: () => ({
        activeIndices: 90 + step,
        refreshes: 20 + step,
        streamMs: 600 + 8 * step,
        uploadMs: 500 + 3 * step,
        uploadedTiles: 40 + step,
        evictedTiles: 0,
        instances: { candidates: 12, rejected: 5, occluded: 1 },
      }),
    },
    30
  );
  run.sample(0, 5);
  step++;
  run.sample(33, 12);
  step++;
  const result = run.sample(150, 5, true);
  assert.equal(result.slowFrames[0].activeIndices, 91);
  assert.equal(result.slowFrames[0].refreshes, 1);
  assert.equal(result.streamMs.max, 8);
  assert.equal(result.uploadMs.max, 3);
  assert.equal(result.instances.rejected, 15);
});

test('current sun sweep protects off-camera casters even on a camera cut', () => {
  const view = instanceView();
  const planes = [
    { normal: { x: 1, y: 0, z: 0 }, d: 0 },
    { normal: { x: 0, y: 1, z: 0 }, d: 0 },
  ];
  const pose = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -140, 20, -188, 1];
  const bounds = extent([1, 1, 1]);
  const direction = { x: 1, y: -0.1, z: 0 };
  view.begin(planes, { direction });
  assert.equal(view.skip(pose, 0, bounds, true), false);
  assert.equal(view.skip(pose, 0, bounds, false), true);
  direction.y = -1;
  assert.equal(view.skip(pose, 0, bounds, true), true);
  direction.x = -1;
  assert.equal(view.skip(pose, 0, bounds, true), true);
  planes[0].normal.x = -1;
  assert.equal(view.skip(pose, 0, bounds, true), false);
  view.begin();
  assert.equal(view.skip(pose, 0, bounds, true), false);
});

test('a surveyed floor uses its real off-centre vertices and converts world coordinates once', () => {
  const view = instanceView();
  const pose = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 15, -188, 1];
  const bounds = { cx: -126, cy: 0, cz: 0, a: 1, b: 1, c: 1 };
  view.begin([{ normal: { x: 1, y: 0, z: 0 }, d: 0 }], { direction: { x: 0, y: -1, z: 0 } });
  assert.equal(view.skip(pose, 0, bounds, true), true);
  pose[12] = 10;
  assert.equal(view.skip(pose, 0, bounds, true), false);
  assert.equal(view.skip(pose, 0, bounds, true, true), true);
  pose[12] = 126;
  assert.equal(view.skip(pose, 0, bounds, true, true), false);
});
