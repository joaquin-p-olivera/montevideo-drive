import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { BoundingBox } from '@babylonjs/core/Culling/boundingBox.js';
import { Observable } from '@babylonjs/core/Misc/observable.js';
import { cascadeCulling, shadowBatch } from '../../src/babylon/cascade-culling.js';

function setup(matrices) {
  const map = { getRenderWidth: () => 1536, onAfterUnbindObservable: new Observable() };
  const shadow = {
    numCascades: matrices.length,
    getCascadeTransformMatrix: (i) => matrices[i],
    getShadowMap: () => map,
  };
  const filter = cascadeCulling(shadow);
  function tile(x, y, z, radius = 0.1) {
    const box = new BoundingBox(
      Vector3.One().scale(-radius),
      Vector3.One().scale(radius),
      Matrix.Translation(x, y, z)
    );
    const mesh = { getBoundingInfo: () => ({ boundingBox: box }), getTotalIndices: () => 6 };
    filter.track(mesh);
    return mesh;
  }
  return { map, shadow, filter, tile };
}

test('each cascade retains crossing boxes and untracked casters without changing the source list', () => {
  const { map, filter, tile } = setup([Matrix.Identity(), Matrix.Scaling(0.2, 0.2, 1)]);
  const moving = {};
  const high = tile(0, 0, 200);
  const edge = tile(-1.104, 0, 0);
  const distant = tile(0, 4, 0);
  const beyond = tile(6, 0, 0);
  const all = [moving, high, edge, distant, beyond];
  const near = map.getCustomRenderList(0, all, 5);
  const far = map.getCustomRenderList(1, all, 5);
  assert.deepEqual(near, [moving, high, edge]);
  assert.deepEqual(far, [moving, high, edge, distant]);
  assert.equal(all.length, 5);
  assert.deepEqual(filter.stats(), [
    { total: 5, rejected: 2, skippedIndices: 12 },
    { total: 5, rejected: 1, skippedIndices: 6 },
  ]);
  map.onAfterUnbindObservable.notifyObservers();
  assert.equal(near.length + far.length, 0);
});

test('rotated sun projects both center and extent and ignores unused list capacity', () => {
  const { map, tile } = setup([Matrix.RotationY(Math.PI / 4), Matrix.Identity()]);
  const corner = tile(1.6, 0, 0);
  const offscreen = tile(0, 0, 3);
  const list = [corner, offscreen, {}];
  assert.deepEqual(map.getCustomRenderList(0, list, 2), [corner]);
});

test('leave single maps, existing hooks and unavailable projections alone', () => {
  assert.equal(setup([Matrix.Identity()]).filter, null);
  const { map, shadow } = setup([null, Matrix.PerspectiveFovLH(1, 1, 0.1, 100)]);
  assert.equal(cascadeCulling(shadow), null);
  for (const index of [0, 1, 2]) assert.equal(map.getCustomRenderList(index, [], 0), null);
});

test('Play culls only static tiles outside the current directional projection', () => {
  const map = { getRenderWidth: () => 2048, onAfterUnbindObservable: new Observable() };
  let transform = Matrix.Identity();
  const culling = cascadeCulling({ getShadowMap: () => map, getTransformMatrix: () => transform }, true);
  const box = new BoundingBox(
    Vector3.One().scale(-0.1),
    Vector3.One().scale(0.1),
    Matrix.Translation(3, 0, 30)
  );
  const tile = { getBoundingInfo: () => ({ boundingBox: box }), getTotalIndices: () => 120 };
  culling.track(tile);
  const actor = {};
  assert.deepEqual(map.getCustomRenderList(0, [actor, tile], 2), [actor]);
  assert.equal(culling.stats()[0].skippedIndices, 120);
  transform = Matrix.Translation(-3, 0, 0);
  assert.deepEqual(map.getCustomRenderList(0, [actor, tile], 2), [actor, tile]);
  transform = Matrix.PerspectiveFovLH(1, 1, 0.1, 100);
  assert.equal(map.getCustomRenderList(0, [actor, tile], 2), null);
});

test('thin caster prefixes are layer-specific and never affect the following colour or reflection pass', () => {
  const { map, shadow, filter } = setup([Matrix.Identity(), Matrix.Scaling(0.01, 0.01, 1)]);
  shadow.getLight = () => ({ direction: Vector3.Down() });
  const moving = { thinInstanceCount: 3, isEnabled: () => true, getTotalIndices: () => 30 };
  const stream = new Float32Array(48);
  for (const [i, x] of [0, 50, 140].entries()) Matrix.Translation(x, 0, 0).copyToArray(stream, i * 16);
  shadowBatch(moving, stream, { a: 1, b: 1, c: 1 });
  filter.receivers([]);
  assert.deepEqual(map.getCustomRenderList(0, [moving], 1), [moving]);
  assert.equal(moving.thinInstanceCount, 1);
  assert.deepEqual(map.getCustomRenderList(1, [moving], 1), [moving]);
  assert.equal(moving.thinInstanceCount, 2);
  map.onAfterUnbindObservable.notifyObservers();
  assert.equal(moving.thinInstanceCount, 3);
  filter.receivers();
  assert.deepEqual(map.getCustomRenderList(0, [moving], 1), [moving]);
  assert.equal(moving.thinInstanceCount, 3);
  filter.receivers([]);
  stream[12] = 100;
  assert.deepEqual(map.getCustomRenderList(0, [moving], 1), []);
  assert.equal(moving.thinInstanceCount, 3);
});

test('a box outside the receiver volume still casts into it along the light ray', () => {
  const { map, shadow, filter, tile } = setup([Matrix.Scaling(0.001, 0.001, 1), Matrix.Identity()]);
  const distant = tile(100, 0, 0);
  filter.receivers([{ normal: new Vector3(-1, 0, 0), d: 20 }]);
  shadow.getLight = () => ({ direction: new Vector3(-1, -1, 0) });
  assert.deepEqual(map.getCustomRenderList(0, [distant], 1), [distant]);
  shadow.getLight = () => ({ direction: new Vector3(1, -1, 0) });
  assert.deepEqual(map.getCustomRenderList(0, [distant], 1), []);
});

test('slice by receiver depth with overlap and keep off-camera casters for mirrors', () => {
  const { map, shadow, filter, tile } = setup([
    Matrix.Scaling(0.001, 0.001, 1),
    Matrix.Scaling(0.001, 0.001, 1),
  ]);
  const light = { direction: Vector3.Down() };
  shadow.getLight = () => light;
  shadow._viewSpaceFrustumsZ = [32, 108];
  shadow.cascadeBlendPercentage = 0.14;
  const planes = [
    { normal: new Vector3(0, 0, 1), d: 0 },
    { normal: new Vector3(0, 0, -1), d: 120 },
    ...[Vector3.Left(), Vector3.Right(), Vector3.Up(), Vector3.Down()].map((normal) => ({ normal, d: 5 })),
  ];
  const all = [tile(0, 0, 8), tile(0, 0, 27), tile(0, 0, 60), tile(0, 40, 60)];
  const list = (i) => map.getCustomRenderList(i, all, all.length);
  filter.receivers(planes);
  assert.deepEqual(list(0), all.slice(0, 2));
  assert.deepEqual(list(1), all.slice(1));
  light.direction = new Vector3(0, -1, -1);
  assert.deepEqual(list(0), [all[0], all[1], all[3]]);
  filter.receivers(planes, [planes]);
  assert.deepEqual(list(0), all);
  shadow._viewSpaceFrustumsZ = undefined;
  filter.receivers(planes);
  assert.deepEqual(list(1), all);
});

test('single sun omits only wholly off-map far batches, without mutating color counts', () => {
  const map = { getRenderWidth: () => 2048, onAfterUnbindObservable: new Observable() };
  let transform = Matrix.Scaling(0.1, 0.1, 1);
  const filter = cascadeCulling({ getShadowMap: () => map, getTransformMatrix: () => transform }, true);
  const batch = () => ({ thinInstanceCount: 2, isEnabled: () => true, getTotalIndices: () => 60 });
  const far = batch(),
    other = batch();
  const stream = new Float32Array(32);
  Matrix.Translation(20, 0, 0).copyToArray(stream, 0);
  Matrix.Translation(-20, 0, 0).copyToArray(stream, 16);
  const box = { a: 1, b: 1, c: 1 };
  shadowBatch(far, stream, null, box);
  shadowBatch(other, stream, box);
  const list = () => map.getCustomRenderList(0, [far, other], 2);
  assert.deepEqual(list(), [other]);
  assert.equal(filter.stats()[0].skippedIndices, 120);
  assert.equal(far.thinInstanceCount, 2);
  // A single caster touching the padded edge keeps the entire batch, even at extreme depth.
  Matrix.Translation(13.02, 0, 500).copyToArray(stream, 0);
  assert.deepEqual(list(), [far, other]);
  assert.equal(far.thinInstanceCount, 2);
  Matrix.Translation(20, 0, 0).copyToArray(stream, 0);
  transform = Matrix.Scaling(0.04, 0.04, 1);
  assert.deepEqual(list(), [far, other]);
  transform = Matrix.PerspectiveFovLH(1, 1, 0.1, 100);
  assert.equal(list(), null);
});
