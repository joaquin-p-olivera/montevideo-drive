import { groundGrid } from '../../src/babylon/terrain.js';
import { retail, retailPaving, bedPaving } from '../../src/babylon/fronts.js';
import { shopRecesses, shopType } from '../../src/babylon/facade-shops.js';
import { triangles } from '../../src/babylon/surface-data.js';
import * as Geo from '../../src/geometry/index.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeCity, Ground } from '../../src/data.js';
import { buildingLayers, streetLayers } from '../../src/babylon/streetscape.js';
import { buildContainers } from '../../src/props.js';
import { matchedElevations, solanoDetails, gradeVerge } from '../../src/solano.js';
import { flattenSetbacks } from '../../src/ground-repair.js';
import { panelUV, relief } from '../../src/babylon/survey-finish.js';
import { CORRUGATED, TIMBER } from '../../src/exterior.js';
import { resolveSigns } from '../../src/road-signs.js';

const file = (name) => readFileSync(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
const props = JSON.parse(file('props.json'));
const city = decodeCity(JSON.parse(file('city.json')), file('city.b64.txt'));
const ground = new Ground(city);

function canvas(t) {
  const previous = globalThis.document,
    path = globalThis.Path2D;
  t.after(() => {
    if (previous) globalThis.document = previous;
    else delete globalThis.document;
    if (path) globalThis.Path2D = path;
    else delete globalThis.Path2D;
  });
  globalThis.Path2D = class {};
  const ctx = {
    measureText: (text) => ({ width: text.length * 48 }),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  globalThis.document = {
    createElementNS: () => ({ addEventListener() {} }),
    createElement: () => ({ getContext: () => new Proxy({ ...ctx }, { get: (c, k) => c[k] ?? (() => {}) }) }),
  };
}

// Independent of the floor slicing code. Sample the inner edge of each
// finished slab in world coordinates against the original LiDAR triangles.
function verifyDecks(city, slabs, rails) {
  const { wall_bld: ids, wall_pos: p } = city.arrays;
  assert.deepEqual(slabs.instanceMatrix.array, rails.instanceMatrix.array);
  const faces = [];
  const point = (i) => new Geo.Point(p[i * 3], p[i * 3 + 2], -p[i * 3 + 1]);
  for (let i = 0; i < ids.length; i += 3) {
    if (!city.buildings[ids[i]][3]) continue;
    const face = new Geo.Triangle(point(i), point(i + 1), point(i + 2));
    const { a, b, c } = face;
    faces.push({ face, left: Math.min(a.x, b.x, c.x) - 0.03, right: Math.max(a.x, b.x, c.x) + 0.03 });
  }
  const m = new Geo.Pose(),
    sample = new Geo.Point(),
    nearest = new Geo.Point();
  const misses = [];
  for (let i = 0; i < slabs.count; i++) {
    slabs.getMatrixAt(i, m);
    for (const x of [-0.5, -0.25, 0, 0.25, 0.5]) {
      sample.set(x, 0, -slabs.geometry.parameters.depth / 2).applyMatrix4(m);
      if (
        !faces.some(
          ({ face, left, right }) =>
            sample.x >= left &&
            sample.x <= right &&
            face.closestPointToPoint(sample, nearest).distanceToSquared(sample) <= 0.03 ** 2
        )
      ) {
        misses.push(i);
        break;
      }
    }
  }
  assert.equal(misses.length, 0, 'Unsupported slabs: ' + misses.length);
}

test('grilles retain every bar and identify only uprights for grazing highlights', (t) => {
  canvas(t);
  const details = solanoDetails(city, new Ground(city));
  const frames = details.map((m) => m.geometry).filter((g) => g?.userData?.uprights);
  assert.equal(frames.length, 2);
  const count = Geo.box().attributes.position.count;
  for (const g of frames) {
    const { first, width, depth } = g.userData.uprights;
    const { position } = g.attributes;
    const grille = width === 0.006;
    assert.equal(first, (grille ? 1 : 5) * count);
    assert.equal(position.count - first, (grille ? 24 : 4) * count);
    for (let i = first; i < position.count; i += count) {
      const span = (axis) => {
        const v = Array.from({ length: count }, (_, j) => position.getComponent(i + j, axis));
        return Math.max(...v) - Math.min(...v);
      };
      assert.ok(Math.abs(span(0) - width) < 1e-6);
      assert.ok(Math.abs(span(2) - depth) < 1e-6);
      assert.equal(span(1), 1);
    }
  }
});

test('every matched elevation and the nested Rambla corner survive district assembly', (t) => {
  canvas(t);
  const ids = new Set(matchedElevations(city).rows.map(([id]) => id));
  const details = solanoDetails(city, ground);
  const survey = details.find((m) => m.userData.solanoAnchors);
  assert.deepEqual(new Set(survey.userData.solanoAnchors), ids);
  assert.equal(ids.size, 216);
  flattenSetbacks(city, ground);
  gradeVerge(details, ground);
  const { parts, stats } = buildingLayers(city, ground, details);
  const corner = parts.filter((m) => m.parent?.name === 'Rambla 1008');
  assert.deepEqual(
    corner.map((m) => m.count),
    [206, 2, 20]
  );
  assert.equal(corner[2].userData.surface, 'balcony-rail');
  assert.equal(corner[1].userData.surface, 'window');
  assert.equal(stats.cornerElements, 228);
  assert.ok(stats.retainingSegments > 250);
  assert.ok(stats.balconySlabs > 1000);
  verifyDecks(city, parts[0], parts[1]);
  for (const mesh of parts) assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
});

test('reviewed signs replace inferred stops and every exported bus stop has one base', (t) => {
  canvas(t);
  const { parts, stats } = streetLayers(props, ground);
  const bySurface = (name) => parts.find((m) => m.userData.surface === name);
  const { posts, furniture } = resolveSigns(props.furniture);
  assert.equal(bySurface('stop-plates').count, furniture.stops.length);
  assert.equal(stats.stopSigns, 29);
  assert.equal(stats.reviewedPosts, posts.length);
  assert.ok(bySurface('road-signs').geometry.index.count > 0);
  assert.equal(stats.streetPlates, 134);
  assert.ok(bySurface('median').geometry.attributes.position.count > 0);
  assert.ok(parts.some((m) => m.name === 'verdi-bump'));
  const paneCount = props.stops.filter((s) => s[4] >= 2).length;
  assert.equal(bySurface('shelter-pane').count, paneCount);
  const shelters = parts.filter((m) => m.userData.busStop);
  const positions = shelters.flatMap((m) =>
    Array.from({ length: m.count }, (_, i) => m.instanceMatrix.array.slice(i * 16 + 12, i * 16 + 15))
  );
  assert.equal(positions.length, props.stops.length);
  for (const [x, y, z] of props.stops)
    assert.ok(positions.some(([u, h, v]) => Math.hypot(x - u, y + v, z - h) < 0.001));
  const [near, far] = buildContainers(props.containers);
  assert.equal(near.count, props.containers.length);
  assert.deepEqual(near.instanceMatrix.array, far.instanceMatrix.array);
  assert.notEqual(near.userData.instanceLOD.near, far.userData.instanceLOD.near);
});

test('facade courses keep their metric size and distinct relief through a sheared panel', () => {
  const g = Geo.box(),
    uv = g.attributes.uv.clone();
  const m = new Geo.Pose().makeScale(6, 3, 0.2);
  m.elements[1] = 1;
  g.setAttribute('finishData', new Geo.Attribute(new Float32Array([CORRUGATED, 2, 4, TIMBER, 1, 2]), 3));
  assert.equal(panelUV(g, m, 0, uv), 'ribs');
  for (let k = 0; k < uv.count; k++)
    if (g.attributes.normal.getZ(k) > 0.5) {
      assert.equal(g.attributes.uv.getX(k), 1 + 3 * uv.getX(k));
      assert.equal(g.attributes.uv.getY(k), 2 + 1.5 * uv.getY(k) + 0.5 * g.attributes.position.getX(k));
    }
  assert.equal(panelUV(g, m, 1, uv), 'boards');
  for (const kind of ['fieldstone', 'roller', 'slips', 'boards', 'ribs', 'folded-sheet']) {
    const { albedo, normal } = relief(kind);
    assert.ok(new Set(albedo.data).size > 2);
    assert.ok(new Set(normal.data).size > 3);
  }
});

test('Play keeps 3D folds on both Ta-Ta faces with one texture period per rib', (t) => {
  canvas(t);
  const sample = decodeCity(JSON.parse(file('city.json')), file('city.b64.txt'));
  const details = solanoDetails(
    sample,
    new Ground(sample),
    undefined,
    undefined,
    false,
    false,
    false,
    null,
    null,
    true
  );
  const panels = [];
  retail(
    details,
    (kind, geo) => {
      if (kind === 'folded-sheet') panels.push(geo);
    },
    { integral: true }
  );
  assert.equal(panels.length, 2);
  for (const [i, folds] of [54, 38].entries()) {
    const { position, normal, uv } = panels[i].attributes;
    assert.equal(panels[i].index.count, folds * 4 * 6);
    for (let j = 0; j < folds; j++) {
      const start = j * 16;
      assert.ok(Math.abs(position.getZ(start) - position.getZ(start + 8) - 0.052) < 1e-6);
      assert.equal(uv.getX(start + 15) - uv.getX(start), 1 / 8);
      assert.equal(normal.getZ(start + 8), -1);
      if (j > 0) {
        assert.equal(position.getX(start - 1), position.getX(start));
        assert.equal(uv.getX(start - 1), uv.getX(start));
      }
    }
  }
});

test('Rivera study opens only eight surveyed bays and reuses the grade under the canopy', (t) => {
  canvas(t);
  const sample = decodeCity(JSON.parse(file('city.json')), file('city.b64.txt'));
  const terrain = new Ground(sample);
  const details = solanoDetails(sample, terrain, undefined, undefined, true);
  flattenSetbacks(sample, terrain);
  gradeVerge(details, terrain);
  const openings = details.find((m) => m.userData.shopOpenings).userData.shopOpenings;
  const rooms = openings.filter((o) => o.recessed);
  assert.equal(rooms.length, 8);
  assert.deepEqual(rooms.map(shopType).filter(Boolean).sort(), ['express', 'grido']);
  assert.equal(new Set(rooms.map((o) => o.angle)).size, 2);
  assert.ok(openings.some((o) => shopType(o) === 'pharmacy' && !o.recessed));
  let faces = 0;
  shopRecesses((kind, color, ...points) => {
    if (kind !== 'retail-room') return;
    assert.ok(points.flat().every(Number.isFinite));
    assert.ok([color.r, color.g, color.b].every(Number.isFinite));
    faces++;
  }, details);
  assert.ok(faces > 0 && faces < 5000);

  const { sidewalk_pos: p, sidewalk_idx: index } = sample.arrays;
  const xyz = Array.from(p, (v, i) => (i % 3 === 1 ? p[i + 1] : i % 3 === 2 ? -p[i - 1] : v));
  const part = triangles(xyz, index);
  let paving;
  retailPaving(part, (kind, g) => {
    assert.equal(kind, 'retail-paving');
    paving = g;
  });
  assert.ok(paving.index.count > 300);
  assert.equal(part.index.count + paving.index.count, index.length);
  const original = new Set();
  for (let i = 0; i < xyz.length; i += 3) {
    if (xyz[i] > -116 && xyz[i] < -88) original.add(xyz.slice(i, i + 3).join());
  }
  const after = paving.attributes.position.array;
  for (let i = 0; i < after.length; i += 3) assert.ok(original.has(after.slice(i, i + 3).join()));
  retailPaving(part, () => assert.fail('duplicate retail pavement'));

  const { nx, ny, cell, sink } = sample.grid;
  const grid = groundGrid(
    (nx - 1) * cell,
    (ny - 1) * cell,
    nx,
    ny,
    (i) => terrain.height[i] - (terrain.flags[i] & 1 ? sink : 0) - 0.015
  );
  const heights = terrain.height.slice();
  const data = grid.attributes.position.array;
  const before = data.slice();
  bedPaving(grid, sample.grid, paving);
  const lowered = data.map((v, i) => before[i] - v).filter((v) => v !== 0);
  assert.ok(lowered.length > 0 && lowered.length < 40);
  assert.ok(lowered.every((v) => v > 0 && v < 0.09));
  assert.deepEqual(terrain.height, heights);
  const once = data.slice();
  bedPaving(grid, sample.grid, paving);
  assert.ok(data.every((v, i) => Math.abs(v - once[i]) < 0.00001));
});

test('Whole-block detailing keeps the surveyed anchors, rooms and street network', (t) => {
  canvas(t);
  function read(block) {
    const sample = decodeCity(JSON.parse(file('city.json')), file('city.b64.txt'));
    const details = solanoDetails(sample, new Ground(sample), undefined, undefined, true, block);
    let points = 0;
    for (const mesh of details) {
      const p = mesh.geometry?.attributes.position;
      if (!p) continue;
      assert.ok(p.array.every(Number.isFinite));
      points += p.array.length / 3;
    }
    return {
      points,
      anchors: details.find((m) => m.userData.solanoAnchors).userData.solanoAnchors,
      rooms: details.find((m) => m.userData.shopOpenings).userData.shopOpenings.filter((o) => o.recessed)
        .length,
      streets: sample.arrays.road_pos,
    };
  }
  const a = read(false),
    b = read(true);
  assert.ok(b.points > a.points);
  assert.ok(b.anchors.includes(879));
  assert.deepEqual(b.anchors, [...a.anchors, 879]);
  assert.equal(b.rooms, 8);
  assert.ok(b.streets.length);
  assert.deepEqual(b.streets, a.streets);
});
