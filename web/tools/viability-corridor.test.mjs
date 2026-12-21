import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StreamManager } from '../src/world/streaming.mjs';
import { fixture } from './viability-stream.mjs';
import { corridor, coverage, runCorridor, samplePose } from './viability-corridor.mjs';

const catalog = fixture();
const samples = ['x5_y5', 'x6_y5', 'x6_y6'].map((tile) => ({
  tile,
  sample: 'center',
  position: catalog.tiles
    .find((t) => t.id === tile)
    .origin.slice(0, 2)
    .map((v) => v + 128),
}));
samples.splice(1, 0, { sample: 'edge', tile: 'x5_y5' });

test('corridor interpolates only between certified adjacent centers and reverses velocity', () => {
  const path = corridor(catalog, samples);
  const [x, y] = samples[0].position;
  assert.deepEqual(
    path.map((p) => p.tile.id),
    ['x5_y5', 'x6_y5', 'x6_y6', 'x6_y5', 'x5_y5']
  );
  assert.deepEqual(samplePose(path, 32, 32), { position: [x + 32, y], velocity: [32, 0] });
  assert.deepEqual(samplePose(path, 256, 32), { position: [x + 256, y], velocity: [0, 32] });
  assert.deepEqual(samplePose(path, 512, 32), { position: [x + 256, y + 256], velocity: [0, -32] });
  assert.deepEqual(samplePose(path, 1024, 32).position, [x, y]);
  assert.equal(corridor(catalog, samples, 2).length, 3);
  assert.throws(() => corridor(catalog, samples, 1), /count/);
  assert.throws(() => corridor(catalog, [samples[0], samples.at(-1)]), /adjacent/);
  assert.throws(() => corridor(catalog, [samples[0], { ...samples[2], position: [0, 0] }]), /catalog/);
});

test('terrain and streets can be ready while a visible building is missing', () => {
  const tile = corridor(catalog, samples)[0].tile;
  const state = {
    active: [tile.id],
    loaded: ['terrain', 'streets', 'props', 'buildings'].map((l) => tile.id + '/' + l),
    visibleBuildingIds: [...tile.buildingIds],
  };
  state.loaded.push('x5_y6/buildings');
  assert.deepEqual(coverage(tile, state), { groundReady: true, ready: false });
  state.visibleBuildingIds.push('x5_y6-shared');
  assert.equal(coverage(tile, state).ready, true);
  state.loaded.shift();
  assert.deepEqual(coverage(tile, state), { groundReady: false, ready: false });
});

function labFixture(radius) {
  const groups = new Map();
  let clock = 0;
  const manager = new StreamManager(
    catalog,
    {
      load: async (task) => task.key,
      attach: (key) => groups.set(key, []),
      visibility(key, task) {
        if (task.layer === 'buildings') groups.set(key, task.ids ?? task.tile.buildingIds);
      },
      dispose: (key) => groups.delete(key),
    },
    { radius }
  );
  return {
    catalog,
    revision: catalog.revision,
    move: (...args) => manager.update(...args),
    snapshot: () => ({
      ...manager.snapshot(),
      visibleBuildingIds: [...groups.values()].flat(),
      geometries: groups.size,
      layerTransforms: Object.fromEntries(groups),
      triangles: 0,
      drawCalls: 0,
    }),
    close: () => manager.close(),
    frame: async () => (clock += 50),
    manager,
  };
}

test('continuous browser run records actual admissions and detects late layers without pausing', async () => {
  for (const radius of [0, 80]) {
    const lab = labFixture(radius);
    const report = await runCorridor(lab, { samples }, lab.frame);
    assert.equal(report.elapsedMs, 32000);
    assert.equal(report.crossings.length, 4);
    assert.equal(report.readyCrossings, radius ? 4 : 0);
    assert.equal(report.groundReadyCrossings, radius ? 4 : 0);
    assert.equal(report.incompleteMs > 0, !radius);
    assert.equal(report.longestGapMs > 0, !radius);
    assert.ok(report.peakReservedBytes <= 32 * 1024 ** 2 && report.peakPending <= 2);
    assert.equal(
      report.afterClose.reservedBytes + report.afterClose.geometries + report.afterClose.pending,
      0
    );
    assert.ok(report.afterClose.disposed >= report.layersCompleted);
  }
});

test('a stalled frame cannot jump across sectors unnoticed or leak resources', async () => {
  const lab = labFixture(80);
  let n = 0;
  await assert.rejects(
    runCorridor(lab, { samples }, async () => (++n < 10 ? n * 50 : 5500)),
    /Frame gap/
  );
  assert.ok(lab.manager.closed);
  assert.equal(lab.snapshot().geometries, 0);
});
