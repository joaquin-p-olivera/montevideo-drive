import test from 'node:test';
import assert from 'node:assert/strict';
import { eyeResponse, shade } from '../../src/babylon/eye-light.js';
import { solar } from '../../src/babylon/solar.js';
import { gameSession } from '../../src/babylon/session.js';
test('dry overcast keeps the street dry and diffuses direct sunlight', () => {
  const { session, settings } = gameSession(new URLSearchParams('weather=cloudy&test=1'));
  assert.equal(session.weather, 'cloudy');
  assert.ok(!settings.storm && !settings.wet);
  const sun = solar(12, false, true);
  assert.ok(sun.sun < solar(12).sun && sun.density < solar(12, true).density);
});
test('roof sampling follows survey axes and adapts on the simulation clock', () => {
  const eye = { x: 16, y: 2, z: -2 };
  let height = 33;
  const ground = { roofAt: (x, y) => (x > -100 && Math.abs(y - 190) < 4 ? height : 0) };
  const sun = { axis: [0.8, 0.6, 0], elevation: 0.6 };
  const response = eyeResponse(ground);
  assert.equal(shade(ground, eye, [-0.8, 0.6, 0]), 0);
  const shaded = response(eye, sun, 0, 0);
  assert.ok(shaded > 1.2);
  height = 0;
  assert.equal(response(eye, sun, 0, 0), shaded);
  const fade = response(eye, sun, 0.1, 0);
  assert.ok(fade < shaded && fade > 1);
  assert.equal(response({ ...eye, x: 50 }, sun, 0.2, 0), 1);
  height = 33;
  assert.equal(response(eye, solar(22), 0.3, 0), 1);
});
