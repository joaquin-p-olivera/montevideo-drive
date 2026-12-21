import test from 'node:test';
import assert from 'node:assert/strict';
import data from '../public/corredor/route.json' with { type: 'json' };
import { advance, itinerary, options, duration } from '../src/corridor/trial.mjs';

test('S17 is default with only explicit comparison variants', () => {
  const read = (s) => options(new URLSearchParams(s));
  assert.equal(read('').stage, 'S17');
  assert.equal(read('stage=s16').ultra, false);
  assert.equal(read('stage=s17-carga').stagedLoader, true);
  assert.equal(read('stage=s17-carga').ultra, false);
  assert.equal(read('stage=fachadas').stage, 'S17');
  assert.equal(read('stage=S17-fachadas').level, 2);
  assert.equal(read('skip=light,x,ao,light').effects, 'skip-ao+light');
  assert.equal(read('fixed=1').fixed, true);
});

test('15 minutes of guided driving alternate lanes, braking at both ends', () => {
  const trip = itinerary(data);
  let lap = 1,
    s = 0,
    v = 0;
  for (let i = 0; i < duration * 30; i++) {
    const route = trip.leg(lap);
    const step = advance(route, s, v, 1 / 30);
    assert.ok(step.point.s > s && step.point.s <= route.length);
    s = step.point.s;
    v = step.speed;
    if (s === route.length) {
      assert.equal(v, 0);
      const other = trip.leg(++lap).sample(0, 1.4);
      assert.ok(Math.abs(Math.hypot(step.point.x - other.x, step.point.y - other.y) - 2.8) < 0.01);
      s = 0;
    }
  }
  assert.ok(lap >= 6);
});
