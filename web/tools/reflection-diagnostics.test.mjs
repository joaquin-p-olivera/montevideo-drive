import assert from 'node:assert/strict';
import test from 'node:test';
import { diagnostics } from '../src/diagnostics.js';

test('F3 splits reflections and keeps the same slow frame across refreshes', (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const saved = { document: globalThis.document, addEventListener: globalThis.addEventListener };
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  });
  const cells = new Map();
  const dl = {
    style: {},
    append(label, field) {
      cells.set(label.textContent, field);
    },
  };
  const canvas = { getContext: () => ({ clearRect() {}, fillRect() {} }) };
  const button = { setAttribute() {} };
  const panel = { querySelector: (selector) => ({ dl, canvas })[selector] ?? {} };
  globalThis.document = {
    querySelector: (selector) => (selector === '#fps' ? button : panel),
    createElement: () => ({}),
  };
  globalThis.addEventListener = () => {};
  const renderer = {
    getContext: () => ({ getExtension: () => null }),
    domElement: { width: 1280, height: 720 },
    info: { render: { calls: 0, triangles: 0 }, reset() {}, memory: { geometries: 0, textures: 0 } },
  };
  const stats = diagnostics(renderer, 'Ultra', true);
  function frame({ wet = 0, probe = 0, shop = 0 } = {}) {
    stats.start(0.016);
    stats.reflections();
    now += 2;
    stats.mark('other');
    if (wet) {
      now += wet;
      stats.mark('wet');
    }
    if (probe) {
      now += probe;
      stats.mark('probe');
    }
    if (shop) {
      now += shop;
      stats.mark('shop');
    }
    now += 1;
    stats.scene(false);
    now += 5;
    stats.hud();
    stats.finish();
    return stats.cpu();
  }
  const spike = frame({ shop: 2463.75, probe: 4, wet: 1 });
  const { lastMs, heldPeak } = spike.reflections;
  assert.deepEqual(lastMs, { shop: 2463.75, probe: 4, wet: 1, other: 3 });
  assert.equal(spike.lastMs.reflections, 2471.75);
  assert.equal(spike.lastMs.frame, 2476.75);
  assert.deepEqual(heldPeak, { ...lastMs, at: now, totalMs: 2471.75 });
  heldPeak.shop = 0; // snapshots cannot change the retained sample
  frame({ wet: 20 });
  now += 500;
  const next = frame({ probe: 90 });
  assert.deepEqual(next.reflections.peakMs, { probe: 90, wet: 20, shop: 0, other: 3 });
  assert.deepEqual(next.reflections.meanMs, { probe: 45, wet: 10, shop: 0, other: 3 });
  assert.equal(next.reflections.heldPeak.shop, 2463.75);
  assert.equal(next.reflections.heldPeak.wet, 1);
  assert.match(cells.get('Pico reflejos · 6 s').textContent, /Vidrieras 2463.8 ms/);
  now += 4900;
  assert.equal(frame().reflections.heldPeak.shop, 2463.75);
  now += 550;
  assert.equal(frame().reflections.heldPeak.probe, 90);
  assert.match(cells.get('Pico reflejos · 6 s').textContent, /Entorno 90.0 ms/);
  frame({ wet: 200 });
  now += 9000; // resume after a long pause between frames
  assert.equal(frame().reflections.heldPeak.totalMs, 3);
  frame({ shop: 2500 });
  button.onclick();
  assert.equal(stats.cpu(), null);
  button.onclick();
  assert.equal(frame().reflections.heldPeak.shop, 0);
});
