import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareSolano, compareSolano } from '../../src/babylon/solano-review.js';
import { skin, enamel, pavementShade } from '../../src/babylon/solano-skin.js';

test('Solano only replaces the lens for the experimental half of a WebGPU review', () => {
  const play = { stablePlay: true, session: {} };
  prepareSolano(new URLSearchParams('solano=1'), play);
  assert.deepEqual(play, { stablePlay: true, session: {} });
  for (const b of [0, 1]) {
    const config = structuredClone(play);
    prepareSolano(new URLSearchParams('test=1&pair=solano&solano=' + b), config);
    assert.deepEqual(config.session, { cap: 30, level: 2, population: {} });
    assert.equal(config.hour, 12);
    assert.equal(config.fixedReview, true);
    assert.equal(config.temporal, !b);
    assert.equal(config.msaa, !!b);
    assert.equal(config.ao, !b);
  }
  assert.throws(() => prepareSolano(new URLSearchParams('test=1&pair=solano'), { ...play, webgl: true }));
});

test('Both shop fronts are indexed strips with a common edge, physical relief and one texture period per eight folds', () => {
  for (const [start, end, n] of [
    [3.6, 18.72, 54],
    [-0.72, 10, 38],
  ]) {
    const {
      attributes: { position: p, uv },
      index,
    } = skin(start, end);
    assert.equal(index.count, n * 24);
    assert.equal(p.count, 2 * (4 * n + 1));
    assert.ok(Math.abs(p.getX(0) - start) < 1e-5);
    assert.ok(Math.abs(p.getX(p.count - 1) - end) < 1e-5);
    assert.equal(uv.getX(p.count - 1), n / 8);
    assert.ok(Math.abs(p.getZ(0) - p.getZ(4) - 0.052) < 1e-5);
    for (let i = 2; i < p.count; i += 2) assert.ok(p.getX(i) > p.getX(i - 2));
    for (const k of index.array) assert.ok(k < p.count);
  }
  const { color, relief, orm } = enamel(128);
  for (const map of [color, relief, orm]) assert.equal(map.data.length, 128 * 128 * 4);
  assert.ok(orm.data[0] < orm.data[128 * 64 * 4]);
  assert.ok(color.data[4 * 8] > color.data[0]);
});
test('Solano checks workload and actual render state even in reverse order', () => {
  function run(solano) {
    const frame = {
      graphics: { solano, hour: 12 },
      webgpu: true,
      motionAA: !solano,
      mainSamples: 4,
      postPasses: 0,
      sectorErrors: 0,
      cap: 30,
      width: 1920,
      height: 1080,
      cars: 100,
      people: 200,
      level: 2,
    };
    return {
      initial: frame,
      final: structuredClone(frame),
      route: 'rivera',
      ticks: 520,
      frameMs: { count: 260 },
    };
  }
  const a = run(false),
    b = run(true);
  assert.equal(compareSolano(a, b).studio, b);
  assert.equal(compareSolano(b, a).baseline, a);
  assert.throws(() => compareSolano(b, b));
  for (const changed of [
    { height: 720 },
    { people: 199 },
    { motionAA: true },
    { mainSamples: 1 },
    { postPasses: 1 },
    { sectorErrors: 1 },
  ]) {
    const bad = structuredClone(b);
    Object.assign(bad.final, changed);
    assert.throws(() => compareSolano(a, bad));
  }
});

test('Contact follows the building on the near sidewalk only and preserves vertex alpha', () => {
  const sidewalk = {
    kind: 'sidewalk',
    positions: [16, 0, 2, 200, 0, 200],
    colors: [1, 1, 1, 0.6, 1, 1, 1, 0.4],
  };
  const curb = { ...sidewalk, kind: 'curb', colors: [...sidewalk.colors] };
  const road = { ...sidewalk, kind: 'road', colors: [...sidewalk.colors] };
  pavementShade([sidewalk, curb, road], { roofAt: (x) => (x > -100 ? 30 : 0) });
  assert.deepEqual(curb.colors, sidewalk.colors);
  assert.ok(sidewalk.colors[0] < 1 && sidewalk.colors[0] >= 0.52);
  assert.deepEqual(sidewalk.colors.slice(3), [0.6, 1, 1, 1, 0.4]);
  assert.equal(road.colors[0], 1);
});
