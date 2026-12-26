import test from 'node:test';
import assert from 'node:assert/strict';
import { modelTrial, trialResult } from '../../src/babylon/model-trial.js';
import { snapshot } from '../../src/babylon/diagnostics.js';

test('only requested actors count toward the Rivera comparison', () => {
  assert.equal(modelTrial(null), null);
  assert.equal(modelTrial('../other'), null);
  const pilot = { vehicle: 'sedan', wardrobe: { commuter: { p3d: 'jacket' }, resident: {} } };
  const trial = modelTrial('all');
  assert.equal(trialResult(trial, pilot).ready, false);
  pilot.wardrobe.resident.p3d = 'scarf';
  assert.equal(trialResult(modelTrial('people'), pilot).ready, true);
  assert.equal(trialResult(trial, pilot).ready, false);
  pilot.hero = { variant: 'taxi' };
  assert.equal(trialResult(modelTrial('civil'), pilot).ready, false);
  assert.deepEqual(trialResult(trial, pilot), { vehicle: 'taxi', people: 2, requested: 'all', ready: true });
  delete pilot.wardrobe;
  assert.equal(trialResult(modelTrial('taxi'), pilot).ready, true);
  assert.equal(trialResult(trial, pilot).ready, false);
});

test('benchmark exports actual trials but keeps the control report free of trial fields', () => {
  const sim = { stats: () => ({}), explore: { state: () => ({ mode: 'drive' }) } };
  const settings = { session: { cap: 30, level: 2 } };
  assert.ok(!('models21' in snapshot(sim, settings)));
  const models21 = trialResult(modelTrial('civil'), { vehicle: 'sedan' });
  assert.equal(snapshot({ ...sim, stats: () => ({ models21 }) }, settings).models21.ready, false);
});
