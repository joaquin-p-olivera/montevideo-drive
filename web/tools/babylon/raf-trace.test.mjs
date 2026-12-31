import test from 'node:test';
import assert from 'node:assert/strict';
import { cadence } from '../../src/babylon/cadence.js';
import { createDrive } from '../../src/babylon/drive.js';
import { rafTrace } from '../../src/babylon/raf-trace.js';

function rows(trace) {
  const { columns, rows } = JSON.parse(JSON.stringify(trace.report()));
  return rows.map((row) => Object.fromEntries(columns.map((key, i) => [key, row[i]])));
}

test('distinguish late dispatch, filtering and RAF gaps, including pause and uncapped', () => {
  let entry = 1012;
  const trace = rafTrace(cadence(), {}, { now: () => entry });
  assert.equal(trace.report().rows.length, 0);
  assert.ok(trace.ready(1000, 30));
  trace.finish(0, 'drive');
  entry = 1042;
  assert.ok(!trace.ready(1017, 30));
  entry = 1051;
  assert.ok(trace.ready(1050, 30));
  trace.finish(0.05, 'bus');
  trace.reset();
  entry = 4009;
  assert.ok(trace.ready(4000, 60));
  trace.finish(0, 'walk');
  entry = 4010;
  assert.ok(trace.ready(4010, 0));
  trace.finish(0.01, 'drone');
  const [a, b, c, d, e] = rows(trace);
  assert.equal(c.busStepsEstimate, 6);
  assert.equal(a.busStepsEstimate, null);
  assert.deepEqual([a.rafMs, a.entryMs, a.deadlineMs, a.frame], [0, 12, null, 0]);
  assert.deepEqual([b.rafMs, b.entryMs, b.deadlineMs, b.entryMinusDeadlineMs], [17, 42, 33.333, 8.667]);
  assert.deepEqual([b.accepted, b.frame, b.dtMs, b.carTicks], [0, null, null, null]);
  assert.deepEqual([c.rafDeltaMs, c.frame, c.dtMs, c.mode], [33, 1, 50, 2]);
  assert.deepEqual(
    [d.segment, d.rafDeltaMs, d.deadlineMs, d.frame, d.dtMs, d.mode],
    [1, null, null, 2, 0, 3]
  );
  assert.deepEqual([e.cap, e.deadlineMs, e.entryMinusDeadlineMs, e.mode], [0, null, null, 4]);
});

test('ring retains only the most recent callbacks and clears recycled frame data', () => {
  const trace = rafTrace(cadence(), {}, { now: () => 0 });
  const n = trace.report().capacity;
  for (let i = 0; i < n + 3; i++) if (trace.ready(i * 10, 30)) trace.finish(0.03, 'drive');
  const r = trace.report();
  assert.equal(r.callbacks, r.admitted + r.filtered);
  assert.equal(r.rows.length, n);
  assert.deepEqual([r.firstCallback, r.endExclusive], [3, n + 3]);
  const data = rows(trace);
  assert.equal(data[0].rafMs, 30);
  assert.equal(data.at(-1).rafMs, (n + 2) * 10);
  for (const row of data)
    if (!row.accepted)
      assert.deepEqual([row.frame, row.dtMs, row.carTicks, row.mode], [null, null, null, null]);
});

test('real player-car ticks include carry, exclude placement and preserve state and decisions', () => {
  const ground = { heightAt: () => 10, roadAt: () => 10, roofAt: () => 0 };
  const make = () =>
    createDrive({ size: [3000, 3000] }, ground, { model: 'gt', x: 0, y: 0, heading: 0 }, true);
  const a = make(),
    b = make(),
    keys = new Set(['KeyW']);
  const reference = cadence(),
    trace = rafTrace(cadence(), b.car, { now: () => now + 1 });
  let now = 0,
    last,
    elapsed = 0;
  const expected = [];
  for (const hz of [59.94, 60, 120]) {
    for (const cap of [30, 60, 0]) {
      reference.reset();
      trace.reset();
      last = undefined;
      for (let i = 0; i < 80; i++) {
        now += i === 40 ? 180 : 1000 / hz;
        const accepted = reference.ready(now, cap);
        assert.equal(trace.ready(now, cap), accepted);
        if (!accepted) continue;
        const dt = last === undefined ? 0 : Math.min(0.1, (now - last) / 1000);
        last = now;
        const before = Math.floor((elapsed + 1e-9) * 60);
        elapsed += dt;
        a.step(dt, keys);
        b.step(dt, keys);
        trace.finish(dt, 'drive');
        expected.push(Math.floor((elapsed + 1e-9) * 60) - before);
        assert.deepEqual(a.state(), b.state());
      }
    }
  }
  const data = rows(trace).filter((r) => r.accepted);
  assert.deepEqual(
    data.map((r) => r.carTicks),
    expected
  );
  assert.ok(data.some((r) => r.carTicks === 6 && r.dtMs === 100));
  assert.ok(data.some((r) => r.dtMs > 0 && r.carTicks === 0));
});

test('observer preserves impact results, ignores placement and leaves unfinished draws identifiable', () => {
  const input = {};
  const car = {
    update(dt, keys) {
      assert.equal(this, car);
      assert.equal(keys, input);
      return dt > 0;
    },
  };
  const trace = rafTrace(cadence(), car, { now: () => 40 });
  assert.ok(trace.ready(0, 30));
  assert.equal(car.update(0, input), false);
  assert.equal(car.update(1 / 60, input), true);
  trace.finish(1 / 60, 'drive');
  assert.ok(trace.ready(34, 30));
  const [complete, unfinished] = rows(trace);
  assert.equal(complete.carTicks, 1);
  assert.deepEqual([unfinished.accepted, unfinished.frame, unfinished.dtMs], [1, null, null]);
});
