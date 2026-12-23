import { test } from 'node:test';
import assert from 'node:assert/strict';
import { driveReview } from '../../src/babylon/route-review.js';

function harness(t, cap) {
  const previous = { window: globalThis.window, document: globalThis.document };
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  t.after(() => {
    for (const [key, value] of Object.entries(previous))
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
  });
  const cpu = [],
    capture = [];
  const sim = {
    engine: {
      gpu: (on) => {
        capture.push(on);
        return null;
      },
      calls: () => 44,
      present() {},
      draw() {},
      setPose() {},
    },
    reset() {},
    ready() {},
    drive: { pose: () => ({}) },
    explore: { state: () => ({ mode: 'drive' }) },
    step(dt, keys) {
      assert.equal(dt, 1 / 60);
      cpu.push([...keys][0]);
    },
    stats: () => ({ residentBytes: cpu.length === 60 ? 999 : 80 }),
  };
  return { sim, settings: { session: { cap, level: 2 } }, cpu, capture };
}

for (const cap of [30, 60])
  test('Rivera review completes the same manoeuvre at ' + cap + ' fps despite a hitch', async (t) => {
    const { sim, settings, cpu, capture } = harness(t, cap);
    let now = 0;
    const report = await driveReview(sim, settings, 520, () => (now += cpu.length === 60 ? 150 : 1000 / cap));
    assert.equal(cpu.length, 520);
    assert.equal(cpu.slice(104, 188).filter((k) => k === 'KeyD').length, 84);
    assert.equal(cpu.filter((k) => k === 'KeyW').length, 436);
    assert.equal(report.frameMs.count, (520 * cap) / 60);
    assert.equal(report.overBudget, 1);
    assert.equal(report.gpuMs, null);
    assert.equal(report.sampledPeak.residentSectorBytes, 999);
    assert.deepEqual(capture, [true, false]);
  });
test('Interruption rejects the sample and releases GPU queries', async (t) => {
  const { sim, settings, capture } = harness(t, 30);
  await assert.rejects(
    driveReview(sim, settings, 6, () => {
      globalThis.window.dispatchEvent(new Event('resize'));
      return 0;
    }),
    /Interrupted/
  );
  assert.deepEqual(capture, [true, false]);
});
