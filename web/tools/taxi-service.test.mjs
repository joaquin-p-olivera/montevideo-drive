import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TaxiService } from '../src/taxi-service.mjs';
import { createGameSave } from '../src/game-save.mjs';

const job = {
  origin: { x: 0, y: 0 },
  pickup: { name: 'Café', x: 20, y: 2 },
  dropoff: { name: 'Plaza', x: 200, y: 0 },
  distance: 180,
};
function session(storage) {
  const save = createGameSave(new URLSearchParams(), storage);
  const car = { pos: job.origin, v: 0 };
  const state = { doors: [], goal: null };
  function checkpoint() {
    assert.ok(
      save.write({
        mode: 'car',
        vehicle: 'sedan',
        quality: 'high',
        weather: 'clear',
        hour: null,
        car: { ...car.pos, heading: 0 },
        ...service.snapshot(),
      })
    );
  }
  const selector = () => job;
  selector.restore = (a, b, origin) => {
    assert.deepEqual([a, b, origin], ['Café', 'Plaza', job.origin]);
    return job;
  };
  const service = new TaxiService({
    saved: save.saved,
    routes: () => selector,
    navigate: (goal) => (state.goal = goal),
    door: (enter) => state.doors.push(enter),
    checkpoint,
  });
  service.restore(save.saved?.taxiTrip);
  return Object.assign(state, {
    service,
    car,
    checkpoint,
    command: (key) => service.action(key, car.pos),
    tick: (seconds, hit = false) => service.update('car', car, seconds, hit, { status: 'active' }),
  });
}

function slot() {
  return {
    getItem() {
      return this.data;
    },
    setItem(key, data) {
      this.data = data;
    },
  };
}

test('reload on both legs, pay once after unloading and keep the receipt in the ledger', () => {
  const storage = slot();
  let s = session(storage);
  s.command('start');
  assert.equal(s.goal.name, 'Café');
  s = session(storage);
  assert.equal(s.tick(1).phase, 'pickup');
  s.car.pos = job.pickup;
  assert.equal(s.tick(3).phase, 'ride');
  assert.deepEqual(s.doors, [true]);
  assert.equal(s.goal.name, 'Plaza');
  s.tick(10);
  s.checkpoint();
  s = session(storage);
  assert.equal(s.goal.name, 'Plaza');
  assert.equal(s.service.mission.elapsed, 10);
  s.tick(10);
  s.car.pos = job.dropoff;
  assert.equal(s.tick(1).phase, 'exiting');
  assert.equal(s.tick(2).phase, 'complete');
  assert.deepEqual(s.doors, [false]);
  assert.equal(s.goal, null);
  assert.equal(s.tick(20).balance, 90);
  s = session(storage);
  assert.equal(s.tick(1).phase, 'idle');
  assert.equal(s.tick(1).trips, 1);
  assert.equal(s.tick(1).balance, 90);
  assert.equal(s.goal, null);
});

test('cancel during transfer, retry, interrupt boarding, keep collision count through reload', () => {
  const storage = slot();
  let s = session(storage);
  s.command('start');
  s.car.pos = job.pickup;
  s.tick(1);
  s.command('cancel');
  assert.equal(s.goal, null);
  assert.equal(s.tick(1).balance, 0);
  s.command('retry');
  assert.equal(s.tick(1).phase, 'boarding');
  s.car.v = 2;
  assert.equal(s.tick(1).phase, 'pickup');
  s.car.v = 0;
  assert.equal(s.tick(3).phase, 'ride');
  s.tick(0.2, true);
  assert.equal(s.tick(0.2, true).incidents, 1);
  s.checkpoint();
  s = session(storage);
  assert.equal(s.tick(22).incidents, 1);
  s.car.pos = job.dropoff;
  assert.equal(s.tick(3).balance, 75);
  assert.equal(s.tick(1).trips, 1);
});

test('discard an invalid or stale trip without losing progress or paying it again', () => {
  const storage = slot(),
    s = session(storage);
  s.command('start');
  const raw = JSON.parse(storage.data);
  for (const patch of [
    { id: 0 },
    { id: 2 },
    { elapsed: -10 },
    { origin: null },
    { incidents: '0' },
    { occupied: 1 },
  ]) {
    storage.data = JSON.stringify({ ...raw, taxiTrip: { ...raw.taxiTrip, ...patch } });
    const next = session(storage);
    assert.equal(next.tick(1).phase, 'idle');
    assert.equal(next.service.account.balance, 0);
  }
});

test('a zero-time refresh during a ride cannot split one collision into two saved incidents', () => {
  const storage = slot();
  const s = session(storage);
  s.command('start');
  s.car.pos = job.pickup;
  assert.equal(s.tick(3).phase, 'ride');
  assert.equal(s.tick(0, true).incidents, 0);
  assert.equal(s.tick(1 / 60, true).incidents, 1);

  // Closing the map resumes with a zero-duration frame and no physics step.
  const before = s.service.snapshot();
  s.tick(0);
  assert.deepEqual(s.service.snapshot(), before);
  assert.equal(s.tick(1 / 60, true).incidents, 1);
  s.checkpoint();
  assert.equal(session(storage).tick(0).incidents, 1);

  // A real gap between contacts still allows a second incident.
  s.tick(1 / 60);
  assert.equal(s.tick(1 / 60, true).incidents, 2);
});

test('120 Hz frames between physics ticks preserve taxi contact but a sampled gap ends it', async () => {
  const { createDrive } = await import('../src/babylon/drive.js');
  const { navigationState } = await import('../src/babylon/navigation-state.js');
  const ground = { heightAt: () => 5, roadAt: () => 5, roofAt: () => 0 };
  const drive = createDrive({ size: [3000, 3000] }, ground, { model: 'taxi', x: 0, y: 0, heading: 0 }, true);
  const nav = navigationState({
    drive,
    explore: { state: () => ({ mode: 'drive' }), walker: () => null },
    pilot: { actors: { vehicles: [] }, start: { shape: 'sedan' } },
  });
  const s = session(slot());
  s.command('start');
  s.car.pos = job.pickup;
  assert.equal(s.tick(3).phase, 'ride');

  // Supply the solver results only. Drive still decides when a physical tick occurs.
  const hits = [true, true, false, true];
  drive.car.update = () => hits.shift();
  const incidents = [];
  for (const impact of [false, true, false, true, false, false, false, true]) {
    drive.step(1 / 120, new Set());
    assert.equal(drive.state().collided, impact);
    incidents.push(s.tick(1 / 120, nav.sample()).incidents);
  }
  assert.deepEqual(incidents, [0, 1, 1, 1, 1, 1, 1, 2]);
  assert.ok(Math.abs(s.service.mission.elapsed - 8 / 120) < 1e-9);
});
