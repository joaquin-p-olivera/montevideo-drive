import test from 'node:test';
import assert from 'node:assert/strict';
import { navigationSave, navigationState } from '../../src/babylon/navigation-state.js';

test('navigation keeps identity, a parked car, and the real route origin in drone mode', () => {
  let car = { x: 12, y: 30, z: 8, heading: 0.4, speed: 4, collided: false };
  let player = { ...car, mode: 'drive' },
    walker = null;
  const state = navigationState({
    drive: { state: () => ({ ...car }) },
    explore: { state: () => ({ ...player }), walker: () => walker },
    pilot: { actors: { vehicles: [] }, start: { shape: 'sedan' } },
  });
  const origin = state.car.pos;
  assert.equal(state.getMode(), 'car');
  car = { ...car, x: 40, collided: true };
  assert.equal(state.sample(), true);
  assert.equal(state.car.pos, origin);
  assert.equal(origin.x, 40);
  walker = { pos: { x: 43, y: 31 }, heading: 0.3 };
  player = { mode: 'walk', heading: 0.6 };
  state.sample();
  assert.equal(state.car.parked, true);
  assert.equal(state.foot.camera.yaw, 0.6);
  player = { mode: 'drone', heading: 0.8, x: 167, y: 188, z: 42 };
  state.sample();
  assert.equal(state.drone.pos.x, 167);
  assert.equal(state.foot.walker.pos.x, 43);
  assert.equal(state.launch(), state.car);
  assert.equal(state.car.pos.x, 40);
});

test('independent WebGPU ledger round-trips validated trips without touching the renderer.js or test mode', () => {
  const memory = new Map([['montevideo-drive:game:v1', 'stable']]);
  const storage = () => ({ getItem: (k) => memory.get(k), setItem: (k, v) => memory.set(k, v) });
  const params = new URLSearchParams();
  const save = navigationSave(params, storage);
  const snapshot = {
    mode: 'car',
    car: { x: 22, y: 31, heading: 0.3 },
    quality: 'high',
    vehicle: 'sedan',
    weather: 'wet',
    hour: null,
    taxi: { trips: 1, lastId: 1, balance: 99 },
    taxiTrip: {
      id: 2,
      pickup: 'Rivera',
      dropoff: 'Verdi',
      origin: { x: 4, y: 5 },
      occupied: false,
      incidents: 0,
      elapsed: 0,
    },
  };
  assert.ok(save.write(snapshot));
  assert.deepEqual(navigationSave(params, storage).saved.taxiTrip, snapshot.taxiTrip);
  assert.equal(memory.get('montevideo-drive:game:v1'), 'stable');
  assert.equal(navigationSave(new URLSearchParams('test'), storage).saved, null);
  assert.equal(
    navigationSave(params, () => {
      throw Error();
    }).write(snapshot),
    false
  );
});

test('desktop saves are isolated from the lab and keep GT, weather, view and destination', async () => {
  const { gameSession } = await import('../../src/babylon/session.js');
  const memory = new Map();
  const storage = () => ({
    getItem: (k) => memory.get(k),
    setItem: (k, v) => memory.set(k, v),
    removeItem: (k) => memory.delete(k),
  });
  const launch = (query) => gameSession(new URLSearchParams(query), storage);
  const { session } = launch('vehicle=gt&weather=rain&hour=19.5&quality=ultra');
  session.remember();
  const data = {
    mode: 'drone',
    car: { x: 12, y: 28, heading: 0.25 },
    walker: { x: 10, y: 29, heading: 0 },
    drone: { x: 85, y: 42, z: 58, yaw: 0, pitch: -0.3 },
    destination: { x: 11, y: 2 },
    vehicle: 'sedan',
    quality: session.quality,
    weather: session.weather,
    hour: session.hour,
  };
  assert.ok(session.save.write(data));
  const { session: again, settings } = launch('');
  assert.deepEqual(again.save.saved, data);
  assert.equal(settings.storm, true);
  assert.equal(settings.hour, 19.5);
  assert.equal(settings.vehicle, 'gt');
  assert.equal(again.level, 2);
  const { preferences } = await import('../../src/babylon/preferences.js');
  assert.equal(preferences(storage).level, 1);
  assert.equal(launch('weather=clear').settings.wet, false);
  assert.equal(launch('test').session.save.saved, null);
  assert.equal(navigationSave(new URLSearchParams(), storage).saved, null);
  assert.equal(again.save.write({ ...data, drone: {} }), false);
  assert.deepEqual(launch('').session.save.saved, data);
});

test('ten taxi fares across mid-ride reloads never settle twice', async () => {
  const { TaxiService } = await import('../../src/taxi-service.mjs');
  const { gameSession } = await import('../../src/babylon/session.js');
  const memory = new Map();
  const storage = () => ({ getItem: (k) => memory.get(k), setItem: (k, v) => memory.set(k, v) });
  const job = {
    origin: { x: 0, y: 0 },
    pickup: { x: 10, y: 0, name: 'A' },
    dropoff: { x: 110, y: 0, name: 'B' },
    distance: 100,
  };
  const selector = () => job;
  selector.restore = () => job;
  const car = { pos: job.origin, v: 0 };
  function reload() {
    const { save } = gameSession(new URLSearchParams(), storage).session;
    const checkpoint = () =>
      assert.ok(
        save.write({
          mode: 'car',
          vehicle: 'sedan',
          quality: 'high',
          weather: 'clear',
          hour: 12,
          car: { ...car.pos, heading: 0 },
          ...service.snapshot(),
        })
      );
    const service = new TaxiService({
      routes: () => selector,
      saved: save.saved,
      navigate() {},
      door() {},
      checkpoint,
    });
    service.restore(save.saved?.taxiTrip);
    return { service, checkpoint, tick: (dt) => service.update('car', car, dt, false, {}) };
  }
  for (let i = 1; i <= 10; i++) {
    let run = reload();
    run.service.action('start', car.pos);
    car.pos = job.pickup;
    run.tick(1);
    run.tick(3);
    assert.ok(run.service.occupied);
    run.tick(45);
    run.checkpoint();
    run = reload();
    assert.ok(run.service.occupied);
    car.pos = job.dropoff;
    run.tick(1);
    run.tick(3);
    const total = run.service.account.balance;
    assert.ok(total > 0);
    assert.equal(run.service.account.trips, i);
    assert.equal(reload().tick(3).balance, total);
  }
});
