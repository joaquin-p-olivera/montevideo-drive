import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drive, fixture } from './viability-stream.mjs';

test('the predictive run covers four crossings, including shared buildings and a reversal', async () => {
  const catalog = fixture();
  const run = await drive(catalog);
  assert.equal(run.crossings, 4);
  assert.equal(run.readyCrossings, 4);
  assert.equal(run.incompleteTicks, 0);
  assert.equal(run.missingBuildingReferences, 0);
  assert.ok(run.cancelledBeforeClose > 0);
  assert.equal(run.staleAttachments, 0);
  assert.deepEqual(run, await drive(catalog));
  const proximity = await drive(catalog, { lookAheadSeconds: 0 });
  assert.ok(proximity.readyCrossings < run.readyCrossings);
  assert.ok(proximity.incompleteTicks > 0);
});

test('a delayed stream and an undersized budget expose missing content', async () => {
  const catalog = fixture();
  const slow = await drive(catalog, { KiBps: 640 });
  assert.ok(slow.maxGapTicks > 0);
  assert.equal(slow.skippedTicks, 0);
  // Four GLBs fit, but the required building owner would be missing.
  const small = await drive(catalog, { limits: { maxBytes: 4 * 1024 ** 2 } });
  assert.equal(small.readyCrossings, 0);
  assert.equal(small.peakReservedBytes, 0);
  assert.ok(small.skippedTicks > 0);
});

test('sparse catalogs fall back to a round trip and never bridge missing sectors', async () => {
  const catalog = fixture();
  catalog.tiles = catalog.tiles.filter((t) => t.index[0] < 2 && t.index[1] === 14);
  assert.equal((await drive(catalog)).crossings, 2);
  catalog.tiles.pop();
  await assert.rejects(drive(catalog), /No adjacent sectors/);
});

test('DE urban route visits the requested centers in order and returns, rejecting gaps', async () => {
  const catalog = fixture();
  const samples = [0, 1, 2].map((i) => {
    const t = catalog.tiles.find((t) => t.id === 'x' + i + '_y4');
    return { tile: t.id, sample: 'center', position: t.origin.slice(0, 2).map((x) => x + 128) };
  });
  const run = await drive(catalog, { samples });
  assert.deepEqual(run.route, ['x0_y4', 'x1_y4', 'x2_y4', 'x1_y4', 'x0_y4']);
  await assert.rejects(drive(catalog, { samples: [samples[0], samples[2]] }), /Non-adjacent/);
});

test('continuous returns keep the same manager and budget without resetting the clock', async () => {
  const catalog = fixture();
  const run = await drive(catalog, { laps: 3 });
  assert.equal(run.crossings, 12);
  assert.equal(run.readyCrossings, 12);
  assert.equal(run.incompleteTicks, 0);
  assert.equal(run.laps.length, 3);
  for (const lap of run.laps) {
    assert.equal(lap.seconds, 32);
    assert.equal(lap.readyCrossings, 4);
    assert.equal(lap.incompleteTicks, 0);
    assert.ok(lap.reservedAtReturn > 0 && lap.reservedAtReturn <= run.peakReservedBytes);
  }
  await assert.rejects(drive(catalog, { laps: 0 }), /Invalid lap/);
});
