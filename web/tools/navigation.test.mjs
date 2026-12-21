import assert from 'node:assert/strict';
import test from 'node:test';
import { Navigation } from '../src/navigation.mjs';

const p = (x, y = 0) => ({ x, y });
const start = p(0);
const goal = { x: 100, y: 0, name: 'Plaza' };
const direct = (a, b) => ({
  points: [a, b],
  streets: ['Rivera'],
  distance: Math.hypot(a.x - b.x, a.y - b.y),
});

test('idle, named destination, left/right, final approach, arrival and clear', () => {
  const route = {
    points: [start, p(25), p(25), p(25, 30), p(75, 30)],
    streets: ['Rivera', '', 'Solano López', 'Solano López'],
    distance: 105,
  };
  const nav = new Navigation(() => route);
  assert.equal(nav.state.status, 'idle');
  nav.setDestination({ ...p(75, 30), name: 'Parada' }, start, 'car');
  const s = nav.state;
  assert.equal(s.status, 'active');
  assert.equal(s.destination.name, 'Parada');
  assert.equal(s.remaining, 105);
  assert.equal(s.turn, 'left');
  assert.equal(s.turnDistance, 25);
  assert.equal(s.street, 'Solano López');
  nav.update(p(12, -2), 'car', 1 / 30);
  assert.equal(s.remaining, 93);
  assert.equal(s.turnDistance, 13);
  assert.deepEqual(s.points[0], p(12));
  nav.update(p(10), 'car', 1 / 30);
  assert.equal(s.remaining, 93);
  nav.update(p(25, 5), 'car', 1 / 30);
  assert.equal(s.turn, 'right');
  assert.equal(s.turnDistance, 25);
  assert.deepEqual(s.points, [p(25, 5), p(25, 30), p(75, 30)]);
  nav.update(p(50, 30), 'car', 1 / 30);
  assert.equal(s.turn, 'arrive');
  assert.equal(s.turnDistance, 25);
  nav.update(p(74, 30), 'car', 1 / 30);
  assert.equal(s.status, 'arrived');
  assert.equal(s.remaining, 0);
  assert.equal(s.turnDistance, 0);
  assert.deepEqual(s.points, []);
  nav.clear();
  assert.equal(nav.state.status, 'idle');
  assert.equal(nav.state.destination, null);
  assert.deepEqual(route.points[0], start);
});

test('a straight street change and a U-turn have distinct prompts', () => {
  const nav = new Navigation(() => ({
    points: [start, p(25), p(60), p(30)],
    streets: ['A', 'B', 'B'],
    distance: 90,
  }));
  nav.setDestination(p(30), start, 'car');
  assert.equal(nav.state.turn, 'straight');
  nav.update(p(27), 'car', 1 / 30);
  assert.equal(nav.state.turn, 'uturn');
  nav.update(p(30), 'car', 1 / 30);
  assert.equal(nav.state.status, 'active');
  nav.update(p(60), 'car', 1 / 30);
  nav.update(p(30), 'car', 1 / 30);
  assert.equal(nav.state.status, 'arrived');
});

test('car arrives at the projected endpoint; walking recalculates the final leg immediately', () => {
  const calls = [];
  const nav = new Navigation((a, b, mode) => {
    calls.push(mode);
    return direct(a, mode === 'car' ? p(80) : b);
  });
  nav.setDestination(goal, start, 'car');
  assert.equal(nav.state.walkDistance, 20);
  assert.deepEqual(nav.state.points.at(-1), p(80));
  nav.update(p(80), 'car', 0.1);
  assert.equal(nav.state.status, 'arrived');
  nav.update(p(80), 'walk', 0);
  assert.equal(nav.state.mode, 'walk');
  assert.equal(nav.state.remaining, 20);
  assert.equal(nav.state.status, 'active');
  nav.update(p(99), 'walk', 0.1);
  assert.equal(nav.state.status, 'arrived');
  assert.deepEqual(calls, ['car', 'walk']);
});

test('a short deviation is ignored, a sustained one recalculates once', () => {
  let calls = 0;
  const nav = new Navigation((a, b) => {
    calls++;
    return direct(a, b);
  });
  nav.setDestination(goal, start, 'walk');
  for (let i = 0; i < 200; i++) nav.update(p(10), 'walk', 1 / 60);
  nav.update(p(10, 8), 'walk', 0.5);
  nav.update(p(11), 'walk', 0.2);
  assert.equal(calls, 1);
  for (let i = 0; i < 180; i++) nav.update(p(11, 8), 'walk', 1 / 60);
  assert.equal(calls, 2);
  assert.deepEqual(nav.state.points[0], p(11, 8));
});

test('unreachable routes retry only after enough movement or a mode change', () => {
  let calls = 0;
  const nav = new Navigation((a, b, mode) => {
    calls++;
    return mode === 'car' ? null : direct(a, b);
  });
  nav.setDestination(goal, start, 'car');
  assert.equal(nav.state.status, 'unreachable');
  assert.deepEqual(nav.state.points, []);
  for (let i = 0; i < 300; i++) nav.update(start, 'car', 1 / 30);
  assert.equal(calls, 1);
  nav.update(p(10), 'car', 0.05);
  assert.equal(calls, 2);
  nav.update(p(20), 'car', 0.05);
  assert.equal(calls, 2);
  nav.update(p(20), 'walk', 0);
  assert.equal(calls, 3);
  assert.equal(nav.state.status, 'active');
});

test('a one-point route at the current position is already complete', () => {
  const nav = new Navigation(() => ({ points: [goal], streets: [], distance: 0 }));
  nav.setDestination(goal, goal, 'walk');
  assert.equal(nav.state.status, 'arrived');
  assert.equal(nav.state.remaining, 0);
});

test('the short connector between Solano López and Rivera gives a single right turn', () => {
  const points = [p(-94.9, 199.1), p(-95.65, 201.11), p(-97.92, 201.6), p(-75, 215.3)];
  const nav = new Navigation(() => ({
    points,
    streets: ['Solano López', 'Solano López', 'Rivera'],
    distance: 31,
  }));
  nav.setDestination(points.at(-1), points[0], 'car');
  assert.equal(nav.state.turn, 'right');
  assert.equal(nav.state.street, 'Rivera');
  nav.update(points[2], 'car', 0.1);
  assert.equal(nav.state.turn, 'arrive');
});

test('short Solano López kink towards Playa del Buceo does not prompt a right turn', () => {
  const points = [p(-34.42, 116.59), p(-32, 115.9), p(-31.4, 113.8), p(-30.2, 112.2), p(83.3, -42.6)];
  const nav = new Navigation(() => ({ points, streets: Array(4).fill('Solano López'), distance: 199 }));
  nav.setDestination(points.at(-1), points[0], 'car');
  assert.equal(nav.state.turn, 'arrive');
  assert.ok(nav.state.turnDistance > 190);
});
