import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDrive } from '../../src/babylon/drive.js';
import { decodeCity, Ground } from '../../src/data.js';
import { roadSampler } from '../../src/wheel-contact.js';

const gas = new Set(['KeyW', 'ShiftLeft']),
  reverse = new Set(['KeyS']);
const asset = (name) => readFileSync(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
const city = decodeCity(JSON.parse(asset('city.json')), asset('city.b64.txt'));

test('the full map can cross the original Rivera boundary on surveyed pavement', () => {
  const ground = new Ground(city);
  ground.roadAt = roadSampler(city.arrays);
  const start = { x: -113.4, y: 187.66, heading: 0.559 };
  const drive = createDrive(city, ground, start, true);
  for (let i = 0; i < 90; i++) drive.step(0.1, gas);
  const { x, y, collided, edge } = drive.state();
  assert.ok(Math.hypot(x + 108, y - 191) > 190 && !edge && !collided);
  assert.ok(Number.isFinite(ground.roadAt(x, y)));
});

test('the swept footprint stops at all four survey limits and can reverse away', () => {
  const flat = { roadAt: () => 12, heightAt: () => 12, roofAt: () => 0 };
  for (const [x, y, heading] of [
    [520, 0, 0],
    [-520, 0, Math.PI],
    [0, 470, Math.PI / 2],
    [0, -470, -Math.PI / 2],
  ]) {
    const drive = createDrive(city, flat, { x, y, heading }, true);
    for (let i = 0; i < 3; i++) drive.step(1, gas);
    const hit = drive.state();
    assert.ok(hit.edge && hit.collided);
    assert.equal(hit.speed, 0);
    assert.ok(Math.abs(hit.x) < 532 && Math.abs(hit.y) < 482);
    drive.step(1, reverse);
    assert.ok(drive.state().speed < 0 && !drive.state().collided);
  }
});

test('the promenade wall remains solid when traffic resets', async () => {
  const { coastBodies } = await import('../../src/babylon/terrain.js');
  const flat = { roadAt: () => 12, heightAt: () => 12, roofAt: () => 0 };
  const coast = coastBodies([
    {
      name: 'rambla-wall',
      count: 1,
      instanceMatrix: { array: Float32Array.of(12, 0, 0, 0, 0, 0.55, 0, 0, 0, 0, 0.36, 0, 25, 12, 30, 1) },
    },
  ]);
  const drive = createDrive(
    { ...city, coastBodies: coast },
    flat,
    { x: 25, y: -20, heading: -Math.PI / 2 },
    true
  );
  const actors = [];
  drive.setVehicles(actors);
  drive.step(1, gas);
  drive.step(1, gas);
  const { collided, y } = drive.state();
  assert.ok(collided && y > -27.6 && y < -27.4);
  assert.equal(actors.length, 0);
});
