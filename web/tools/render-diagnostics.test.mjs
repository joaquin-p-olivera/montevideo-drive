import assert from 'node:assert/strict';
import test from 'node:test';
import { diagnostics } from '../src/diagnostics.js';

test('F3 separates composer passes, skips disabled work and detaches on close', (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const saved = { document: globalThis.document, addEventListener: globalThis.addEventListener };
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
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
  const panel = { querySelector: (selector) => ({ dl, canvas })[selector] ?? {} };
  const button = { setAttribute() {} };
  globalThis.document = {
    querySelector: (selector) => (selector === '#fps' ? button : panel),
    createElement: () => ({}),
  };
  globalThis.addEventListener = () => {};
  const render = { calls: 0, triangles: 0 };
  const renderer = {
    getContext: () => ({ getExtension: () => null }),
    domElement: { width: 1280, height: 720 },
    info: {
      render,
      reset() {
        render.calls = render.triangles = 0;
      },
      memory: { geometries: 4, textures: 8 },
    },
  };
  function draw(ms, calls, triangles) {
    now += ms;
    render.calls += calls;
    render.triangles += triangles;
  }
  function submit(ms) {
    draw(ms, this.count, this.triangles);
    return this.count;
  }
  const color = { render: submit, count: 101, triangles: 5000 };
  const gtao = { render: submit, count: 90, triangles: 4000 };
  const stats = diagnostics(renderer, 'Ultra', false, { color, gtao });
  assert.equal(color.render, submit);
  button.onclick();
  function frame(colorMs, aoMs, postMs) {
    stats.start(0.016);
    stats.reflections();
    draw(3, 7, 600);
    stats.scene(postMs > 0);
    if (postMs) {
      assert.equal(color.render(colorMs), 101);
      if (aoMs) gtao.render(aoMs);
      draw(postMs, 8, 16);
    } else draw(colorMs, 101, 5000);
    stats.hud();
    stats.finish();
  }
  frame(4, 2, 1);
  const first = stats.cpu();
  assert.equal(first.lastMs.render, 7);
  assert.deepEqual(first.passes.lastMs, { color: 4, gtao: 2, post: 1, direct: 0 });
  assert.deepEqual(first.passes.calls, { color: 101, gtao: 90, post: 8, direct: 0 });
  assert.deepEqual(first.passes.triangles, { color: 5000, gtao: 4000, post: 16, direct: 0 });
  assert.match(cells.get('  · Color y sombras').title, /101 dibujos/);
  assert.equal(cells.get('  · Directo').hidden, true);
  frame(7, 1, 2);
  now += 500;
  frame(1, 0, 8);
  const second = stats.cpu();
  assert.deepEqual(second.passes.meanMs, { color: 4, gtao: 0.5, post: 5, direct: 0 });
  assert.deepEqual(second.passes.peakMs, { color: 7, gtao: 1, post: 8, direct: 0 });
  assert.equal(second.passes.calls.gtao, 0);
  assert.equal(second.passes.triangles.gtao, 0);
  assert.equal(second.peakMs.render, 10);
  second.passes.calls.color = -1;
  assert.equal(stats.cpu().passes.calls.color, 101);
  now += 500;
  frame(9, 0, 0);
  const direct = stats.cpu().passes;
  assert.deepEqual(direct.lastMs, { color: 0, gtao: 0, post: 0, direct: 9 });
  assert.deepEqual(direct.calls, { color: 0, gtao: 0, post: 0, direct: 101 });
  assert.deepEqual(direct.triangles, { color: 0, gtao: 0, post: 0, direct: 5000 });
  assert.equal(cells.get('  · Directo').hidden, false);
  assert.equal(cells.get('  · Otros efectos').hidden, true);
  button.onclick();
  assert.equal(color.render, submit);
  assert.equal(gtao.render, submit);
  button.onclick();
  frame(3, 2, 1);
  assert.deepEqual(stats.cpu().passes.lastMs, { color: 3, gtao: 2, post: 1, direct: 0 });
});
