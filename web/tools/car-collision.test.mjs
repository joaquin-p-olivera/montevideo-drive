import test from 'node:test';
import assert from 'node:assert/strict';
import { carBlocked, resolveCarMove } from '../src/car-collision.mjs';

const ground = (building = () => false, heightAt = () => 1) => ({
  roofAt: (x, y) => (building(x, y) ? 10 : 0),
  heightAt,
});
const origin = { x: 0, y: 0 };
const wall = ground((x) => x >= 5);
function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 0.001, `${actual} vs ${expected}`);
}
function checkHit(map, move) {
  assert.equal(move.collided, true);
  assert.equal(carBlocked(map, move.x, move.y, move.heading), false);
}

test('free travel keeps the proposed pose, signed speed and wheel distance', () => {
  const move = resolveCarMove(ground(), origin, 0, -3, -4, 0.8, -7);
  assert.deepEqual(move, { x: -3, y: -4, heading: 0.8, speed: -7, distance: 5, collided: false });
});

test('frontal sweep stops at a thin obstacle even with a clear destination', () => {
  const map = ground((x) => x >= 5 && x < 5.25);
  const move = resolveCarMove(map, origin, 0, 12, 0, 0, 33);
  checkHit(map, move);
  close(move.x, 2.8);
  close(move.distance, 2.8);
  assert.equal(move.speed, 0);
});

test('continued throttle against wall does not bounce, then reverse escapes', () => {
  let move = resolveCarMove(wall, origin, 0, 6, 0, 0, 15);
  for (let i = 0; i < 60; i++) {
    move = resolveCarMove(wall, move, 0, move.x + 0.01, 0, 0, 0.6);
    checkHit(wall, move);
    close(move.x, 2.8);
    assert.equal(move.speed, 0);
  }
  const back = resolveCarMove(wall, move, 0, 1, 0, 0, -4);
  assert.equal(back.collided, false);
  assert.equal(back.speed, -4);
});

test('glancing contacts slide along wall with signed tangential speed', () => {
  for (const sign of [-1, 1]) {
    const angle = Math.atan2(4, 3);
    const map = ground((x) => sign * x >= 4);
    const move = resolveCarMove(map, origin, angle, 6 * sign, 8 * sign, angle, 5 * sign);
    checkHit(map, move);
    close(move.x, sign * (4 - 2.1 * 0.6 - 0.8 * 0.8));
    close(move.y, 8 * sign);
    close(move.speed, 4 * sign);
    assert.ok(move.distance < 10);
  }
});

test('two perpendicular walls stop the slide at the corner', () => {
  const map = ground((x, y) => x >= 5 || y >= 6);
  const move = resolveCarMove(map, origin, 0, 8, 8, 0, 12);
  checkHit(map, move);
  close(move.x, 2.8);
  close(move.y, 5.2);
  assert.equal(move.speed, 0);
});

test('reverse stops before entering the sea', () => {
  const map = ground(undefined, (x) => (x < -5 ? -0.3 : -0.2));
  const move = resolveCarMove(map, origin, 0, -7, 0, 0, -7);
  checkHit(map, move);
  close(move.x, -2.9);
  assert.equal(move.speed, 0);
});

test('world boundary applies to the bumper on all four sides', () => {
  const map = ground();
  for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const move = resolveCarMove(map, { x: 1345 * c, y: 1345 * s }, angle, 1351 * c, 1351 * s, angle, 15);
    checkHit(map, move);
    close(Math.hypot(move.x, move.y), 1347.8);
    assert.equal(move.speed, 0);
  }
});

test('swept rotation detects a corner even with both endpoints clear', () => {
  const map = ground((x) => x >= 2.23);
  assert.equal(carBlocked(map, 0, 0, 0), false);
  assert.equal(carBlocked(map, 0, 0, Math.PI / 2), false);
  const move = resolveCarMove(map, origin, 0, 0, 0, Math.PI / 2, 0);
  checkHit(map, move);
  assert.ok(move.heading > 0 && move.heading < Math.PI / 4);
});

test('wrapped heading takes the short arc', () => {
  const map = ground((x, y) => y > 1);
  const move = resolveCarMove(map, origin, Math.PI - 0.01, 0, 0, -Math.PI + 0.01, 0);
  assert.equal(move.collided, false);
});
