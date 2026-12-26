import test from 'node:test';
import assert from 'node:assert/strict';
import { modelTrial, trialResult } from '../../src/babylon/model-trial.js';
import { snapshot } from '../../src/babylon/diagnostics.js';

const parse = (query) => modelTrial(new URLSearchParams(query));
test('Rivera uses production vehicles and preserves native scenes and pair benchmarks', () => {
  for (const query of [
    '',
    'models=unknown',
    'models=all&reparto=16',
    'models=people&reparto=-1',
    'models=taxi&reparto=2',
    ...['calle', 'descanso', 'conflicto'].map((scene) => 'models=all&reparto=' + scene),
  ])
    assert.equal(parse(query), null);
  assert.deepEqual(parse('models=all&pair=street'), { requested: 'all', vehicle: 'taxi', pair: 10 });
  assert.deepEqual(parse('models=people&reparto=0'), { requested: 'people', vehicle: 'sedan', pair: 0 });
  assert.deepEqual(parse('models=civil'), { requested: 'civil', vehicle: 'sedan', pair: null });
  assert.deepEqual(parse('models=taxi'), { requested: 'taxi', vehicle: 'taxi', pair: null });
});
test('only the two requested catalog entries, working atlas and mounted vehicle pass', () => {
  const actor = (castIndex, key) => ({ rig: {}, entry: { key }, castIndex, atlasReady: () => true });
  const pilot = {
    vehicle: 'taxi',
    hero: { triangles: 24337 },
    wardrobe: { commuter: actor(30, 'f03'), resident: actor(31, 'f04') },
  };
  const trial = parse('models=all&reparto=15');
  const result = () => trialResult(trial, pilot);
  assert.deepEqual(result(), {
    requested: 'all',
    vehicle: 'taxi',
    pair: 15,
    actors: ['f03', 'f04'],
    people: 2,
    ready: true,
  });
  assert.equal(trialResult(parse('models=all'), pilot).ready, false);
  assert.equal(trialResult(parse('models=people&reparto=15'), pilot).ready, false);
  pilot.wardrobe.commuter.atlasReady = () => false;
  assert.equal(result().ready, false);
  pilot.wardrobe = { commuter: { rig: {} }, resident: { rig: {} } };
  assert.equal(result().ready, false);
  assert.equal(trialResult(parse('models=taxi'), pilot).ready, true);
  delete pilot.hero;
  assert.equal(trialResult(parse('models=taxi'), pilot).ready, false);
});
test('snapshots preserve measured identities without adding trial fields to controls', () => {
  const sim = { stats: () => ({}), explore: { state: () => ({ mode: 'drive' }) } };
  const settings = { session: { cap: 30, level: 2 } };
  assert.ok(!('models21' in snapshot(sim, settings)));
  const models21 = trialResult(parse('models=all'), { vehicle: 'sedan' });
  assert.equal(snapshot({ ...sim, stats: () => ({ models21 }) }, settings).models21.ready, false);
});
