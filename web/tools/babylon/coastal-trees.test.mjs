import { FreeCamera, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { easternBank } from '../../src/surroundings.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { perimeterHeight } from './backdrop.mjs';
import { backdrop, perimeterTree } from '../../src/babylon/backdrop.js';

test('coastal support follows both triangles of the skirt, including flooded edges', () => {
  const p = {
    count: 4,
    getX: (i) => (i % 2) * 40,
    getZ: (i) => -40 * Math.floor(i / 2),
    getY: (i) => [-4, 4, 8, 8][i],
  };
  assert.equal(perimeterHeight(p, 5, 5), -1.5);
  assert.equal(perimeterHeight(p, 20, 20), 6);
  assert.equal(perimeterHeight(p, 30, 30), 7);
  assert.equal(perimeterHeight(p, 44, 10), -Infinity);
});

test('perimeter trees have an opaque stem overlapping crown and soil', () => {
  const tree = perimeterTree();
  const ys = tree.positions.filter((_, i) => i % 3 === 1);
  assert.ok(Math.min(...ys) < 0);
  assert.ok(Math.max(...ys) > 0.9);
  assert.equal(tree.colors.length, ys.length * 4);
  assert.ok(tree.positions.every(Number.isFinite));
  assert.ok(Math.max(...tree.indices) < ys.length);
});

test('the eastern bank turns inland after the point and rejoins the original foundations', () => {
  assert.equal(easternBank(0, 0, 8).z, 0);
  assert.ok(easternBank(65, -10, 8).z > 0);
  assert.ok(easternBank(260, 30, 8).z < 0);
  for (let d = 0; d <= 800; d += 10) {
    assert.equal(easternBank(d, 120, 12).z, 12);
    let last = -5;
    for (let y = -40; y <= 120; y += 5) {
      const { z } = easternBank(d, y, 12);
      assert.ok(z >= last && z <= 12);
      last = z;
    }
  }
});

test('a trunk beyond the snapped survey edge sits on the correct sloping face', () => {
  const p = {
    count: 9,
    getX: (i) => [520, 550, 600][i % 3],
    getZ: (i) => -40 * Math.floor(i / 3),
    getY: (i) => [-30, 10, 5][i % 3],
  };
  assert.equal(perimeterHeight(p, 550, 22), 10);
  assert.equal(perimeterHeight(p, 560, 20), 9);
  assert.equal(perimeterHeight(p, 590, 25), 6);
});

test('perimeter crowns follow the current camera, keeping edge trees, static history and full cell bounds', () => {
  const engine = new NullEngine({ renderWidth: 512, renderHeight: 512 });
  try {
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    scene.needsPreviousWorldMatrices = true;
    const camera = new FreeCamera('eye', new Vector3(0, 3, 0), scene);
    camera.fov = Math.PI / 2;
    camera.minZ = 0.1;
    camera.maxZ = 200;
    const terrain = [0, 0, 0, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1];
    // The third tree's pivot is outside the 90 degree frustum but its
    // crown crosses the right edge. All trees share a single cell.
    const trees = [2, 0, 40, 8, 2, 40, 0, 2, 9, 2, 41, 0, 40, 10, 4];
    backdrop(scene, Float32Array.from([3, 0, 3, ...terrain, ...trees]));
    const cell = scene.getMeshByName('Outer crowns');
    const full = cell.getBoundingInfo().boundingBox.maximumWorld.clone();
    const uploads = [];
    const update = cell.thinInstanceBufferUpdated.bind(cell);
    cell.thinInstanceBufferUpdated = (kind) => {
      uploads.push(kind);
      update(kind);
    };
    function look(x, z) {
      camera.setTarget(new Vector3(x, 3, z));
      scene.updateTransformMatrix(true);
      scene.onBeforeCameraRenderObservable.notifyObservers(camera);
      assert.deepEqual(cell.getBoundingInfo().boundingBox.maximumWorld.asArray(), full.asArray());
      assert.equal(cell.getTotalIndices(), perimeterTree().indices.length);
      if (!cell.isVisible) return [];
      const { matrixData, previousMatrixData } = cell._thinInstanceDataStorage;
      assert.deepEqual(previousMatrixData, matrixData);
      return Array.from({ length: cell.thinInstanceCount }, (_, i) => matrixData[16 * i + 12]);
    }
    assert.deepEqual(look(0, 1), [2, 41]);
    assert.deepEqual(uploads, ['matrix', 'previousMatrix']);
    uploads.length = 0;
    assert.deepEqual(look(0, 1), [2, 41]);
    assert.deepEqual(uploads, []);
    assert.deepEqual(look(1, 0), [40, 41]);
    assert.deepEqual(uploads, ['matrix', 'previousMatrix']);
    assert.deepEqual(look(0, -1), []);
    assert.deepEqual(look(0, 1), [2, 41]);
    scene.skipFrustumClipping = true;
    assert.deepEqual(look(0, -1), [2, 40, 41]);
  } finally {
    engine.dispose();
  }
});
