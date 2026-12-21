import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPreferences, createGameSave } from '../src/game-save.mjs';

const key = 'montevideo-drive:game:v1';
const params = new URLSearchParams();
const car = { x: -301.25, y: 127, heading: 7.4 };
const walker = { x: -304, y: 126, heading: -1.5 };
const drone = { x: 50, y: -150, z: 87, yaw: -3.4, pitch: -0.45 };
const destination = { x: -43, y: 200, name: 'Rambla República de Chile' };
const base = {
  mode: 'car',
  car,
  walker: null,
  drone: null,
  destination,
  quality: 'ultra',
  vehicle: 'hatch',
  weather: 'wet',
  hour: 0,
};

function memory() {
  const items = new Map();
  return {
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => items.set(k, v),
    removeItem: (k) => items.delete(k),
  };
}

test('round-trips car, parked car and walker, drone, and drone over a parked car', () => {
  const storage = memory();
  storage.setItem('audio', 'on');
  const game = createGameSave(params, storage);
  assert.equal(game.saved, null);
  for (const data of [
    base,
    { ...base, mode: 'walk', walker },
    { ...base, mode: 'drone', drone, car: null, destination: null, hour: null },
    { ...base, mode: 'drone', drone, walker },
  ]) {
    assert.equal(game.write(data), true);
    assert.deepEqual(game.saved, data);
    assert.deepEqual(createGameSave(params, storage).saved, data);
    assert.equal(JSON.parse(storage.getItem(key)).version, 1);
  }
  assert.ok(game.clear());
  assert.equal(game.saved, null);
  assert.equal(createGameSave(params, storage).saved, null);
  assert.equal(storage.getItem('audio'), 'on');
});

test('URL arguments win independently, midnight is saved and null keeps the clock live', () => {
  const url = new URL('https://example.org/?quality=low&vehicle=suv&grass=1');
  const local = new URLSearchParams(url.search);
  assert.equal(applyPreferences(local, base), local);
  assert.deepEqual(Object.fromEntries(local), {
    quality: 'low',
    vehicle: 'suv',
    grass: '1',
    weather: 'wet',
    hour: '0',
  });
  assert.equal(url.search, '?quality=low&vehicle=suv&grass=1');
  const fixed = new URLSearchParams('weather=&hour=17.5');
  applyPreferences(fixed, base);
  assert.equal(fixed.get('weather'), '');
  assert.equal(fixed.get('hour'), '17.5');
  assert.equal(applyPreferences(new URLSearchParams(), { ...base, hour: null }).has('hour'), false);
});

test('test mode never reads, writes or deletes storage and ignores saved preferences', () => {
  let calls = 0;
  const storage = new Proxy(
    {},
    {
      get() {
        calls++;
        throw Error('unexpected storage access');
      },
    }
  );
  const query = new URLSearchParams('test=1');
  const game = createGameSave(query, storage);
  assert.equal(game.saved, null);
  assert.equal(game.write(base), false);
  assert.equal(game.clear(), false);
  assert.equal(calls, 0);
  assert.equal(applyPreferences(query, base).toString(), 'test=1');
});

test('blocked storage, corrupt JSON and unknown versions leave startup usable', (t) => {
  const unavailable = () => {
    throw new Error('blocked');
  };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: unavailable });
  const blocked = createGameSave(params);
  assert.equal(blocked.saved, null);
  assert.equal(blocked.write(base), false);
  assert.equal(blocked.clear(), false);
  const storage = memory();
  for (const raw of [
    '{',
    '[]',
    'null',
    'x'.repeat(10000),
    JSON.stringify(base),
    JSON.stringify({ ...base, version: 2 }),
    JSON.stringify({ ...base, version: 1, mode: 'walk' }),
  ]) {
    storage.setItem(key, raw);
    const game = createGameSave(params, storage);
    assert.equal(game.saved, null);
    assert.equal(storage.getItem(key), raw);
    assert.equal(game.write(base), true);
  }
  const game = createGameSave(params, { ...storage, setItem: unavailable, removeItem: unavailable });
  assert.equal(game.write({ ...base, hour: 5 }), false);
  assert.equal(game.clear(), false);
  assert.deepEqual(game.saved, base);
});

test('invalid or incomplete state cannot replace a valid save', () => {
  const storage = memory(),
    game = createGameSave(params, storage);
  game.write(base);
  const original = storage.getItem(key);
  for (const patch of [
    { mode: 'boat' },
    { car: null },
    { mode: 'walk' },
    { mode: 'drone' },
    { walker },
    { mode: 'drone', drone, walker, car: null },
    { mode: 'walk', walker: { ...walker, x: Infinity } },
    { car: { ...car, heading: NaN } },
    { car: { ...car, y: 1500 } },
    { car: { ...car, x: '1' } },
    { mode: 'drone', drone: { ...drone, z: 601 } },
    { mode: 'drone', drone: { ...drone, pitch: 100 } },
    { destination: { y: 1 } },
    { hour: '3' },
    { hour: 24 },
    { hour: -1 },
    { weather: 'snow' },
    { quality: 'broken' },
    { vehicle: 'invalid' },
  ]) {
    assert.equal(game.write({ ...base, ...patch }), false);
    assert.equal(storage.getItem(key), original);
  }
});

test('copies coordinates and discards live object references and unrelated data', () => {
  const storage = memory(),
    game = createGameSave(params, storage);
  const live = {
    ...base,
    car: { ...car },
    destination: { ...destination, name: ' Estación\nBuceo ' },
    version: 123,
  };
  live.car.scene = live;
  assert.ok(game.write(live));
  live.car.x = 0;
  assert.deepEqual(game.saved, { ...base, destination: { ...destination, name: 'Estación Buceo' } });
  assert.deepEqual(createGameSave(params, storage).saved, game.saved);
});
