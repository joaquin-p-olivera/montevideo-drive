import assert from 'node:assert/strict';
import test from 'node:test';
import { diagnostics } from '../src/diagnostics.js';

function panel(t) {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const saved = { document: globalThis.document, addEventListener: globalThis.addEventListener };
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  const rows = new Map();
  const dl = {
    style: {},
    append(label, value) {
      rows.set(label.textContent, value);
    },
  };
  const canvas = { getContext: () => ({ clearRect() {}, fillRect() {} }) };
  const button = { setAttribute() {} };
  const overlay = { querySelector: (name) => ({ dl, canvas })[name] ?? {} };
  globalThis.document = {
    querySelector: (key) => (key === '#fps' ? button : overlay),
    createElement: () => ({}),
  };
  globalThis.addEventListener = () => {};
  const gl = {
    QUERY_RESULT_AVAILABLE: 1,
    QUERY_RESULT: 2,
    opened: null,
    count: 0,
    deleted: 0,
    ready: 0,
    disjoint: false,
    getExtension: () => ({ TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 }),
    createQuery() {
      return this.fail === this.count + 1 ? null : ++this.count;
    },
    beginQuery(type, id) {
      assert.equal(this.opened, null, 'nested timer query');
      this.opened = id;
    },
    endQuery() {
      assert.ok(this.opened);
      this.opened = null;
    },
    deleteQuery() {
      this.deleted++;
    },
    getParameter() {
      return this.disjoint;
    },
    getQueryParameter(id, key) {
      if (key === this.QUERY_RESULT_AVAILABLE) return id <= this.ready;
      assert.ok(id <= this.ready, 'blocking read');
      return id * 1e6;
    },
  };
  const render = { calls: 0, triangles: 0 };
  const renderer = {
    getContext: () => gl,
    domElement: { width: 1280, height: 720 },
    info: {
      render,
      reset() {
        render.calls = render.triangles = 0;
      },
      memory: { geometries: 2, textures: 2 },
    },
  };
  const color = {
    render() {
      render.calls++;
    },
  };
  const gtao = {
    enabled: true,
    render() {
      if (this.fail) throw Error('lost');
      render.calls++;
    },
  };
  const stats = diagnostics(renderer, 'Ultra', false, { color, gtao });
  function draw(post = true) {
    now += 500;
    stats.start(0.033);
    stats.reflections();
    stats.scene(post);
    if (post) {
      color.render();
      if (gtao.enabled) gtao.render();
    }
    render.calls++;
    stats.hud();
    stats.finish();
    assert.equal(gl.opened, null);
  }
  return { stats, rows, gtao, gl, draw, toggle: button.onclick };
}

test('F3 publishes all GPU passes together, skipping sampling while results are pending', (t) => {
  const { stats, rows, gl, draw, toggle } = panel(t);
  assert.equal(stats.gpu(), null);
  toggle();
  draw(); // first sample
  gl.ready = 3;
  for (let i = 0; i < 5; i++) draw();
  assert.equal(gl.count, 4);
  assert.equal(stats.gpu(), null);
  gl.ready = 4;
  draw();
  assert.deepEqual(stats.gpu(), { frame: 1, reflections: 1, color: 2, gtao: 3, post: 4, scene: 9 });
  stats.gpu().scene = 0;
  assert.equal(stats.gpu().scene, 9);
  assert.equal(rows.get('GPU · escena y efectos').textContent, '9.0 ms');
  assert.equal(rows.get('GPU · oclusión (GTAO)').textContent, '3.0 ms');
  for (let i = 0; i < 4; i++) draw();
  assert.equal(gl.count, 8);
  gl.ready = 7;
  draw(); // don't mix a new partial sample with the previous one
  assert.equal(stats.gpu().frame, 1);
  gl.disjoint = true;
  draw();
  assert.equal(stats.gpu(), null);
  assert.equal(gl.deleted, gl.count);
});

test('F3 skips disabled GTAO, handles direct drawing and frees queries on close', (t) => {
  const { stats, rows, gtao, gl, draw, toggle } = panel(t);
  gtao.enabled = false;
  toggle();
  gl.ready = 20;
  draw();
  draw();
  assert.deepEqual(stats.gpu(), { frame: 1, reflections: 1, color: 2, post: 3, scene: 5 });
  assert.equal(rows.get('GPU · oclusión (GTAO)').hidden, true);
  for (let i = 0; i < 5; i++) draw(false);
  assert.deepEqual(stats.gpu(), { frame: 6, reflections: 4, direct: 5, scene: 5 });
  toggle();
  assert.equal(stats.gpu(), null);
  toggle();
  draw();
  assert.equal(stats.gpu(), null);
  assert.ok(gl.deleted < gl.count);
  toggle();
  assert.equal(gl.deleted, gl.count);
});

test('allocation and render failures discard the whole sampled frame', (t) => {
  const { stats, gtao, gl, draw, toggle } = panel(t);
  toggle();
  gl.fail = 3;
  draw();
  assert.equal(gl.count, 2);
  assert.equal(gl.deleted, 2);
  assert.equal(stats.gpu(), null);
  toggle();
  toggle();
  gl.fail = null;
  gtao.fail = true;
  assert.throws(draw, /lost/);
  assert.equal(gl.opened, null);
  assert.equal(gl.deleted, gl.count);
});

test('a dropped frame cannot leak an active query into the next frame', (t) => {
  const { stats, toggle, gl, draw } = panel(t);
  toggle();
  stats.start(0.033);
  stats.reflections();
  stats.scene(true);
  assert.ok(gl.opened);
  draw();
  assert.equal(stats.gpu(), null);
  assert.equal(gl.deleted, gl.count);
});

test('resolution feedback uses one non-blocking interval with F3 hidden and consumes it once', (t) => {
  const { stats, gl, draw, toggle } = panel(t);
  function sample(dt = 1 / 30, scale = 0.55) {
    const ms = stats.budgetSample(dt, scale);
    stats.beginBudget();
    stats.endBudget();
    return ms;
  }
  for (let i = 0; i < 20; i++) assert.equal(sample(1 / 30, 1), null);
  assert.equal(gl.count, 0);
  assert.equal(sample(), null);
  for (let i = 0; i < 5; i++) assert.equal(sample(), null);
  assert.equal(gl.count, 1); // slow query, never wait or enqueue another
  gl.ready = 1;
  assert.equal(sample(), 1);
  for (let i = 0; i < 4; i++) assert.equal(sample(), null);
  assert.equal(gl.count, 2);
  toggle(); // F3 owns the GPU timer and cancels the background query
  assert.equal(gl.deleted, 2);
  gl.ready = 20;
  draw();
  draw();
  assert.equal(stats.budgetSample(1 / 30, 0.55), 3 + 4 + 5 + 6);
  assert.equal(stats.budgetSample(1 / 30, 0.55), null);
  assert.equal(gl.count, 6);
  toggle();
  assert.equal(sample(), null);
  assert.equal(sample(0), null); // pause, reset before polling
  assert.equal(gl.deleted, gl.count);
  assert.equal(sample(), null);
  gl.disjoint = true;
  assert.equal(sample(), null);
  assert.equal(gl.deleted, gl.count);
});

test('F3 keeps reporting after a stall but stale frames never justify more pixels', (t) => {
  const { stats, gl, toggle, draw } = panel(t);
  toggle();
  draw();
  assert.equal(stats.budgetSample(0.4, 0.55), null);
  gl.ready = 10;
  draw();
  assert.equal(stats.gpu().scene, 9);
  assert.equal(stats.budgetSample(0.033, 0.55), null);
  for (let i = 0; i < 5; i++) draw();
  assert.equal(stats.budgetSample(0.033, 0.55), 7 + 8 + 5 + 6);
});
