import test from 'node:test';
import assert from 'node:assert/strict';
import { TaxiEconomy } from '../src/taxi-economy.mjs';
import { createGameSave } from '../src/game-save.mjs';

const empty = { balance: 0, trips: 0, lastId: 0 };
const trip = { id: 1, distance: 1000, elapsed: 120, incidents: 0 };
const state = {
  mode: 'car',
  car: { x: 1, y: 2, heading: 0 },
  walker: null,
  drone: null,
  destination: null,
  quality: 'high',
  vehicle: 'sedan',
  weather: 'clear',
  hour: null,
};

function memory() {
  const items = new Map();
  return {
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => items.set(k, v),
    removeItem: (k) => items.delete(k),
  };
}

test('whole UYU fares depend on the agreed route, with flat bonuses for safe driving', () => {
  const economy = new TaxiEconomy();
  const base = economy.quote(1000);
  assert.equal(base, 123);
  assert.ok(economy.quote(500.75) < base);
  assert.deepEqual(economy.snapshot(), empty);
  const pay = (changes) => new TaxiEconomy().settle({ ...trip, ...changes });
  assert.equal(pay({ incidents: 1 }), base);
  assert.equal(pay({ elapsed: 300 }), base + Math.round(0.15 * base));
  assert.equal(pay({ elapsed: 100 }), base + Math.round(0.2 * base));
  assert.equal(pay({ elapsed: 100 }), pay({ elapsed: 250 }));
  assert.ok(pay({ elapsed: 50 }) < pay({ elapsed: 100 }));
  assert.equal(pay({ odometer: 9000, reroute: 3000 }), pay({}));
  assert.ok(Number.isInteger(pay({ distance: 715.83 })));
});

test('a reload cannot credit a replay, skip an ID or roll back completed trips', () => {
  const storage = memory();
  const open = () => createGameSave(new URLSearchParams(), storage);
  const original = new TaxiEconomy();
  const first = original.settle(trip);
  assert.equal(original.settle(trip), 0);
  assert.equal(original.settle({ ...trip, id: 3 }), 0);
  assert.ok(open().write({ ...state, taxi: original.snapshot() }));
  const loaded = new TaxiEconomy(open().saved.taxi);
  assert.deepEqual(loaded.snapshot(), { balance: first, trips: 1, lastId: 1 });
  assert.equal(loaded.settle(trip), 0);
  const second = loaded.settle({ ...trip, id: 2, incidents: 1 });
  assert.ok(second > 0);
  assert.equal(loaded.settle(trip), 0);
  assert.equal(loaded.settle({ ...trip, id: 2 }), 0);
  assert.deepEqual(loaded.snapshot(), { balance: first + second, trips: 2, lastId: 2 });
});

test('invalid inputs leave the account and next valid ID unchanged', () => {
  const economy = new TaxiEconomy();
  for (const distance of [0, -1, Infinity, NaN, Number.MAX_VALUE, '90', null]) {
    assert.equal(economy.quote(distance), 0);
    assert.equal(economy.settle({ ...trip, distance }), 0);
  }
  for (const patch of [
    { id: 0 },
    { id: 1.1 },
    { id: '1' },
    { elapsed: 0 },
    { elapsed: -1 },
    { elapsed: '3' },
    { elapsed: Infinity },
    { incidents: -1 },
    { incidents: 0.1 },
    { incidents: NaN },
    { incidents: undefined },
  ]) {
    assert.equal(economy.settle({ ...trip, ...patch }), 0);
  }
  assert.equal(economy.settle(null), 0);
  assert.deepEqual(economy.snapshot(), empty);
  assert.ok(economy.settle(trip) > 0);
  const rich = { balance: Number.MAX_SAFE_INTEGER, trips: 1, lastId: 1 };
  const full = new TaxiEconomy(rich);
  assert.equal(full.settle({ ...trip, id: 2 }), 0);
  assert.deepEqual(full.snapshot(), rich);
});

test('snapshots copy validated fields only, without sharing state', () => {
  const data = { balance: 155, trips: 1, lastId: 1, unrelated: 'discard' };
  const ledger = new TaxiEconomy(data);
  data.balance = 999;
  ledger.snapshot().lastId = 100;
  assert.deepEqual(ledger.snapshot(), { balance: 155, trips: 1, lastId: 1 });
  for (const bad of [
    null,
    {},
    [],
    { ...empty, balance: 100 },
    { ...data, balance: NaN },
    { ...data, lastId: 2 },
    { ...data, trips: -1, lastId: -1 },
    { ...data, balance: 1.5 },
  ]) {
    assert.deepEqual(new TaxiEconomy(bad).snapshot(), empty);
  }
});

test('legacy saves keep their shape, a corrupt ledger does not erase the world', () => {
  const storage = memory();
  const open = () => createGameSave(new URLSearchParams(), storage);
  assert.ok(open().write(state));
  assert.deepEqual(open().saved, state);
  assert.ok(open().write({ ...state, taxi: empty }));
  assert.equal(open().write({ ...state, taxi: { ...empty, trips: 1 } }), false);
  assert.deepEqual(open().saved.taxi, empty);
  const corrupt = JSON.stringify({ ...state, version: 1, taxi: { ...empty, balance: -10 } });
  assert.deepEqual(createGameSave(new URLSearchParams(), { getItem: () => corrupt }).saved, state);
});
