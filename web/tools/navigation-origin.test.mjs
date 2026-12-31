import assert from 'node:assert/strict';
import test from 'node:test';
import { Navigation } from '../src/navigation.mjs';
import { createRouter } from '../src/navigation-router.mjs';

const street = (y) => ({
  direction: 'forward',
  pts: [
    [0, y],
    [100, y],
  ],
});
const route = createRouter([street(0), street(100)], []);
const goal = { x: 90, y: 0 };
const away = { x: 0, y: 20 };

test('only an absent driving origin with a projected destination prompts a retry', () => {
  const gps = new Navigation(route);
  assert.equal(route(away, goal, 'car'), null);
  const state = gps.setDestination(goal, away, 'car');
  assert.equal(state.status, 'unreachable');
  assert.equal(state.missingProjection, 'origin');
  assert.deepEqual(state.destination, goal);
  assert.deepEqual(state.points, []);
  assert.equal(gps.update(away, 'car', 5), state);
  assert.equal(gps.update(away, 'walk', 0).missingProjection, undefined);
  assert.equal(gps.setDestination({ ...goal, taxi: true }, away, 'car').missingProjection, undefined);
  for (const y of [0, 20]) {
    assert.equal(gps.setDestination({ x: 90, y: 50 }, { x: 0, y }, 'car').missingProjection, 'destination');
  }
  for (const from of [
    { x: 0, y: 100 },
    { x: 99, y: 0 },
  ]) {
    const disconnected = gps.setDestination(goal, from, 'car');
    assert.equal(disconnected.status, 'unreachable');
    assert.equal(disconnected.missingProjection, undefined);
  }
  gps.setDestination(goal, away, 'car');
  assert.equal(gps.clear().missingProjection, undefined);
});

for (const hz of [30, 60, 120]) {
  test('GPS keeps the retry cadence and drops the hint on recovery at ' + hz + ' Hz', () => {
    const gps = new Navigation(route);
    gps.setDestination(goal, away, 'car');
    const p = { x: 0, y: 9 };
    for (let k = 1; k < hz * 1.5; k++) assert.equal(gps.update(p, 'car', 1 / hz).missingProjection, 'origin');
    gps.update(p, 'car', 1 / hz);
    gps.update(p, 'car', 1 / hz);
    assert.equal(gps.state.status, 'active');
    assert.equal(gps.state.missingProjection, undefined);
    assert.deepEqual(gps.state.points, route(p, goal, 'car').points);
  });
}
