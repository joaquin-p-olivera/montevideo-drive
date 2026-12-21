import assert from 'node:assert/strict';
import test from 'node:test';
import { diagnostics } from '../src/diagnostics.js';

// Use the panel itself, not a second implementation of the sampler.
test('F3 measures complete frames, independent peaks and split CPU categories', (t) => {
  let now = 0,
    clockReads = 0,
    contexts = 0,
    keydown;
  t.mock.method(performance, 'now', () => {
    clockReads++;
    return now;
  });
  const cells = new Map();
  const rows = {
    style: {},
    append(label, value) {
      cells.set(label.textContent, value);
    },
  };
  const button = { setAttribute() {} };
  const canvas = { getContext: () => ({ clearRect() {}, fillRect() {} }) };
  const panel = { querySelector: (selector) => ({ dl: rows, canvas })[selector] ?? {} };
  const saved = { document: globalThis.document, addEventListener: globalThis.addEventListener };
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  globalThis.document = {
    querySelector: (selector) => (selector === '#fps' ? button : panel),
    createElement: () => ({}),
  };
  globalThis.addEventListener = (type, handler) => {
    if (type === 'keydown') keydown = handler;
  };
  const renderer = {
    getContext() {
      contexts++;
      return { getExtension: () => null };
    },
    domElement: { width: 1280, height: 720 },
    info: { reset() {}, render: { calls: 6, triangles: 400 }, memory: { geometries: 3, textures: 4 } },
  };
  const stats = diagnostics(renderer, 'PC', false);
  const toggle = () => keydown({ code: 'F3', preventDefault() {} });
  function frame(sim, cull, render) {
    if (!stats.enabled) return;
    stats.start(0.016);
    now += sim;
    stats.mark('simulation');
    now += cull;
    stats.mark('culler');
    now += 1;
    stats.mark('world');
    now += 2;
    stats.mark('simulation');
    now += 3;
    stats.reflections();
    now += 1;
    stats.scene();
    now += render;
    stats.hud();
    now += 1;
    stats.finish();
  }

  frame(1, 1, 2);
  assert.equal(contexts, 0);
  assert.equal(clockReads, 0);
  assert.equal(stats.cpu(), null);
  toggle();
  frame(1, 1, 2); // initial preview
  assert.equal(stats.cpu().windowId, 1);
  frame(25, 3, 2); // 38 ms, largest simulation slice
  frame(1, 2, 30); // 41 ms, largest render slice
  assert.equal(stats.cpu().lastMs.render, 30);
  assert.equal(stats.cpu().windowId, 1);
  now += 500;
  frame(1, 1, 1); // 11 ms; last frame has neither spike
  const report = stats.cpu();
  assert.equal(report.windowId, 2);
  assert.equal(report.frames, 3);
  assert.deepEqual(report.peakMs, {
    frame: 41,
    simulation: 27,
    culler: 3,
    world: 4,
    reflections: 1,
    render: 30,
    hud: 1,
  });
  assert.deepEqual(report.meanMs, {
    frame: 30,
    simulation: 11,
    culler: 2,
    world: 4,
    reflections: 1,
    render: 11,
    hud: 1,
  });
  assert.equal(report.lastMs.frame, 11);
  assert.equal(cells.get('Simulación').textContent, '11.0 / 27.0');
  assert.equal(cells.get('Cuadro completo').textContent, '30.0 / 41.0');
  assert.equal(cells.get('GPU · escena y efectos').textContent, 'No disponible');
  report.peakMs.frame = 0;
  assert.equal(stats.cpu().peakMs.frame, 41);
  now += 500;
  frame(1, 1, 1);
  assert.equal(stats.cpu().peakMs.frame, 11);
  toggle();
  assert.equal(stats.cpu(), null);
  button.onclick();
  frame(1, 1, 1);
  assert.equal(stats.cpu().windowId, 1);
  assert.equal(stats.cpu().peakMs.frame, 11);
});
