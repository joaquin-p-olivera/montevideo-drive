import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeCity } from '../../src/data.js';
import { matchedElevations } from '../../src/solano.js';
import { roadSampler } from '../../src/wheel-contact.js';
import { applyCorridor, loadCorridor } from '../../src/world/rivera-corridor.mjs';
import { compileCorridor, calibrate } from './rivera-corridor.mjs';

const asset = (name) => readFileSync(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
const raw = asset('city.b64.txt');
const city = decodeCity(JSON.parse(asset('city.json')), raw);
city.core = 'common-test.bin';
const pack = compileCorridor(city, raw, city.core);
const payload = JSON.stringify(pack);
city.riveraPatch = createHash('sha256').update(payload).digest('hex');

test('the four pilot tiles resolve distinct owners and preserve authored walls', () => {
  const tiles = pack.sectors.map((s) => s.id);
  const dependencies = pack.sectors
    .flatMap((s) => s.buildingDependencies)
    .filter((d) => !tiles.includes(d.tile));
  assert.equal(pack.grid.crs, 'EPSG:5382');
  assert.match(pack.verticalReference, /unverified/);
  assert.deepEqual(tiles.toSorted(), ['x0_y-7', 'x0_y-8', 'x1_y-7', 'x1_y-8']);
  assert.equal(new Set(dependencies.map((d) => d.tile)).size, 5);
  assert.equal(new Set(dependencies.flatMap((d) => d.ids)).size, 27);
  const authored = new Set(matchedElevations(city).rows.map(([id]) => id));
  assert.ok(authored.has(980));
  const byLocal = new Map(),
    byRegional = new Map();
  for (const [i, id, name, tile] of pack.fronts) {
    assert.ok(tiles.includes(tile) || dependencies.some((d) => d.tile === tile && d.ids.includes(name)));
    assert.ok(!authored.has(id));
    assert.equal(city.arrays.wall_bld[i], id);
    assert.ok(city.arrays.wall_front[i]);
    assert.equal(byLocal.get(id) ?? name, name);
    assert.equal(byRegional.get(name) ?? id, id);
    byLocal.set(id, name);
    byRegional.set(name, id);
  }
  assert.equal(byLocal.size, 51);
  assert.equal(new Set(pack.fronts.map(([i]) => i)).size, 82);
  assert.ok(payload.length < 20 * 1024);
  assert.throws(() => compileCorridor(city, raw + ' ', city.core), /Incompatible/);
});

test('calibration checks withheld samples, rejects discontinuities and never extrapolates', () => {
  const { ties, checks, gap, rmse, maxError, raw } = pack.calibration;
  assert.equal(ties.length, 25);
  assert.equal(checks, 23);
  assert.ok(gap < 1e-6 && rmse < 0.004 && maxError < 0.01 && raw[0] > 0.6);
  const level = () => 10,
    slope = (_, y) => 11 + y;
  const profile = calibrate(level, slope, slope, 0, 0, 2.5);
  assert.equal(profile.height(2.25), 10);
  assert.equal(profile.height(2.51), undefined);
  assert.equal(profile.height(-0.01), undefined);
  const spike = (_, y) => (y === 0.5 ? 12 : 10);
  assert.throws(() => calibrate(level, level, spike, 0, 0, 2), /tolerance/);
  assert.throws(() => calibrate(level, spike, spike, 0, 0, 2), /tolerance/);
  assert.throws(() => calibrate(level, level, () => undefined, 0, 0, 2), /overlap/);
});

test('replacement faces preserve projected area, winding, road coverage and contact', () => {
  const a = city.arrays,
    old = a.road_concrete_idx.slice();
  const { roads } = applyCorridor(city, pack);
  assert.deepEqual(a.road_concrete_idx, old);
  const p = roads.road_pos;
  assert.deepEqual(p.subarray(0, a.road_pos.length), a.road_pos);
  const area = (i, j, k) =>
    ((p[j * 3] - p[i * 3]) * (p[k * 3 + 1] - p[i * 3 + 1]) -
      (p[j * 3 + 1] - p[i * 3 + 1]) * (p[k * 3] - p[i * 3])) /
    2;
  let difference = 0;
  for (const [name, rows] of Object.entries(pack.road.changes)) {
    let extra = 0;
    for (const [offset, ...faces] of rows) {
      const source = area(...a[name].subarray(offset, offset + 3));
      let total = 0;
      assert.deepEqual([...roads[name].subarray(offset + extra, offset + extra + faces.length)], faces);
      for (let j = 0; j < faces.length; j += 3) {
        const part = area(...faces.slice(j, j + 3));
        assert.ok(part * source > 0);
        total += part;
      }
      assert.ok(Math.abs(total - source) < 0.0001);
      difference += Math.abs(total) - Math.abs(source);
      extra += faces.length - 3;
    }
    assert.equal((roads[name] ?? a[name]).length, a[name].length + extra);
  }
  assert.ok(Math.abs(difference) < 1e-7);
  const local = roadSampler(a),
    render = roadSampler({ ...a, ...roads });
  const { x, start, end } = pack.calibration;
  for (let i = 0; i <= 470; i++) {
    const y = start + (i * (end - start)) / 470;
    for (const east of [x - 0.01, x, x + 0.01]) {
      const z = local(east, y);
      if (east === x) assert.ok(Number.isFinite(z));
      if (z === undefined) assert.equal(render(east, y), undefined);
      else assert.ok(Math.abs(render(east, y) - z) < 0.00501);
    }
  }
});

test('only the isolated test requests the patch and invalid inputs fall back atomically', async (t) => {
  let requests = 0;
  const request = async (url) => {
    requests++;
    assert.equal(url, './babylon/sectors/rivera-' + city.riveraPatch + '.json');
    return new Response(payload);
  };
  const query = '?test&corridor=rivera';
  for (const search of ['?test', '?corridor=rivera', query + '&pair=solano', query + '&solano=1'])
    assert.equal(await loadCorridor(city, search, request), undefined);
  assert.equal(requests, 0);
  assert.equal((await loadCorridor(city, query, request)).fronts.size, 82);
  assert.equal(requests, 1);
  t.mock.method(console, 'warn', () => {});
  assert.equal(await loadCorridor(city, query, async () => new Response('{}')), undefined);
  assert.equal(await loadCorridor({ ...city, core: 'stale' }, query, request), undefined);
  assert.equal(await loadCorridor(city, query, async () => new Response('', { status: 404 })), undefined);
  const invalid = structuredClone(pack);
  invalid.road.changes.road_concrete_idx[0][1] = -1;
  assert.throws(() => applyCorridor(city, invalid), /Invalid corridor face/);
});
