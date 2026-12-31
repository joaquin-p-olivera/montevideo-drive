import * as Geo from '../../src/geometry/index.js';
import { NullEngine, Scene, Quaternion } from '@babylonjs/core';
import { gridoSign } from '../../src/babylon/fronts.js';
import { templates, vehicleRotation } from '../../src/babylon/blocks.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { panelModel, panelStreams } from '../../src/babylon/mapped-fronts.js';
import { matchedElevations } from '../../src/solano.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeCity, Ground } from '../../src/data.js';
import { solanoDetails, gradeVerge } from '../../src/solano.js';
import { flattenSetbacks } from '../../src/ground-repair.js';
import { buildingLayers, streetLayers } from '../../src/babylon/streetscape.js';
import { survey } from '../../src/babylon/district.js';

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

// Check each input separately so equal counts cannot hide a lost instance
// behind a duplicate on a different lot. Compare before tile rebasing.
test('survey adapter preserves individual transforms, vertices and triangle counts', async (t) => {
  canvas(t);
  globalThis.HTMLCanvasElement = class {};
  t.after(() => delete globalThis.HTMLCanvasElement);
  const file = (name) => readFileSync(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
  const city = decodeCity(JSON.parse(file('city.json')), file('city.b64.txt'));
  const props = JSON.parse(file('props.json'));
  const ground = new Ground(city);
  const owners = new WeakMap();
  const details = solanoDetails(city, ground, undefined, owners);
  const designs = new Map(
    matchedElevations(city).rows.map(([id]) => [id, { source: 'survey', instances: 0, materials: {} }])
  );
  const finishes = ['paint', 'plaster', 'brick', 'boards', 'metal', 'fieldstone', 'roller', 'slips', 'ribs'];
  flattenSetbacks(city, ground);
  gradeVerge(details, ground);
  const meshes = [
    ...details,
    ...buildingLayers(city, ground, details).parts,
    ...streetLayers(props, ground).parts,
  ];
  let count = 0;
  for (const mesh of meshes) {
    // Separate GPU instance batches, LOD alternatives and custom signs
    // do not pass through this adapter.
    if (
      !mesh.isMesh ||
      mesh.userData.shadowOnly ||
      mesh.userData.instanceLOD?.near === false ||
      mesh.name.startsWith('More Buceo ') ||
      ['Grido disc', 'Grido arm'].includes(mesh.name)
    )
      continue;
    const source = mesh.geometry;
    const matrices = [];
    const ids = owners.get(mesh);
    const corner = mesh.parent?.name === 'Rambla 1008';
    if (corner && !designs.has(1008)) designs.set(1008, { source: 'corner', instances: 0, materials: {} });
    let triangles = 0;
    survey(
      [mesh],
      (kind, g, m, tint) => {
        const i = matrices.length;
        const id = corner ? 1008 : ids?.[i];
        if (id != null) {
          const row = designs.get(id);
          assert.ok(row, 'Missing owner ' + id);
          const { finishData, exposedGlass, roomLight } = source.attributes;
          if (finishData) assert.equal(kind, finishes[finishData.getX(i)], 'Finish on ' + id);
          if (exposedGlass) {
            const level = roomLight.getX(i);
            assert.equal(
              kind,
              exposedGlass.getX(i)
                ? 'balcony-rail'
                : level > 0.92
                  ? 'cool-room'
                  : level > 0
                    ? 'warm-room'
                    : 'window',
              'Glazing on ' + id
            );
          }
          const rgb = mesh.instanceColor;
          if (rgb)
            assert.deepEqual(
              [tint.r, tint.g, tint.b],
              [rgb.getX(i), rgb.getY(i), rgb.getZ(i)],
              'Tint on ' + id
            );
          row.instances++;
          row.materials[kind] = (row.materials[kind] ?? 0) + 1;
        }
        assert.deepEqual(g.attributes.position.array, source.attributes.position.array, mesh.name);
        triangles += (g.index?.count ?? g.attributes.position.count) / 3;
        if (kind !== 'display') matrices.push(Array.from(m.elements));
      },
      false,
      { integral: true }
    );
    const n = mesh.isInstancedMesh ? mesh.count : 1;
    assert.equal(matrices.length, n, mesh.name);
    assert.equal(triangles, ((source.index?.count ?? source.attributes.position.count) * n) / 3, mesh.name);
    for (let i = 0; i < n; i++) {
      const m = new Geo.Pose();
      if (mesh.isInstancedMesh) mesh.getMatrixAt(i, m);
      else m.copy(mesh.matrix);
      assert.deepEqual(matrices[i], Array.from(m.elements), mesh.name + ' #' + i);
    }
    count += n;
  }
  t.diagnostic(count + ' individual survey transforms checked');
  assert.ok(count > 2000);
  for (const [id, row] of designs) assert.ok(row.instances > 0, 'Missing instances for ' + id);
  const bytes = gunzipSync(readFileSync(new URL('../../public/assets/panels.bin', import.meta.url)));
  const model = await panelModel(Uint8Array.from(bytes).buffer, async (blob) => ({ size: blob.size }));
  const { streams, doors } = panelStreams(model, city, props.bdetails);
  const offsets = model.parts.map(() => 0);
  for (const { building, near, door } of model.panels) {
    assert.ok(!designs.has(building), 'Conflicting panel ' + building);
    const row = { source: 'panel', triangles: 0, materials: {}, entry: door };
    if (door !== null) assert.ok(doors.has(props.bdetails.doors[door]));
    for (const { primitive: k, firstTriangle, count } of near) {
      const [kind, geometry] = streams[k],
        part = model.parts[k];
      assert.equal(kind, 'panel-' + part.material.name);
      const source = part.geometry.index.array.subarray(3 * firstTriangle, 3 * (firstTriangle + count));
      const emitted = geometry.index.array.subarray(offsets[k], offsets[k] + 3 * count);
      assert.deepEqual(emitted, source, 'Panel indices on ' + building);
      offsets[k] += 3 * count;
      row.triangles += count;
      row.materials[kind] = (row.materials[kind] ?? 0) + count;
    }
    designs.set(building, row);
  }
  assert.ok(designs.get(1008)?.instances);
  const walls = new Set(city.arrays.wall_bld);
  for (const id of designs.keys()) assert.ok(walls.has(id), 'Unknown owner ' + id);
  t.diagnostic(designs.size + ' authored buildings checked');
  if (process.env.DESIGN_REPORT)
    writeFileSync(process.env.DESIGN_REPORT, JSON.stringify(Object.fromEntries(designs), null, 2));
});

test('native rotation retains YZX poses on sloped streets', () => {
  for (const heading of [-3, -0.6, 0, 1.9, Math.PI]) {
    const expected = new Geo.Rotation().setFromEuler(new Geo.Angles(0.23, heading, -0.37, 'YZX'));
    const actual = vehicleRotation(Quaternion.Identity(), 0.23, heading, -0.37);
    for (const key of ['x', 'y', 'z', 'w']) assert.ok(Math.abs(actual[key] - expected[key]) < 1e-7);
  }
});

test('More Buceo levels and both faces of the Grido sign survive their dedicated paths', (t) => {
  canvas(t);
  const file = (name) => readFileSync(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
  const city = decodeCity(JSON.parse(file('city.json')), file('city.b64.txt'));
  const parts = solanoDetails(city, new Ground(city));
  const engine = new NullEngine(),
    scene = new Scene(engine);
  t.after(() => engine.dispose());
  const more = parts.filter((m) => m.name.startsWith('More Buceo '));
  assert.deepEqual(
    more.map((m) => m.name),
    ['More Buceo decks', 'More Buceo frames', 'More Buceo panels']
  );
  const groups = templates(scene, more);
  for (const [i, source] of more.entries()) {
    const { mesh, select } = groups[i];
    assert.equal(select(-110, 187, 150), source.count);
    assert.equal(source.count, more[0].count);
    assert.equal(mesh.getTotalVertices(), source.geometry.attributes.position.count);
    assert.equal(
      mesh.getTotalIndices(),
      source.geometry.index?.count ?? source.geometry.attributes.position.count
    );
    const matrices = mesh.thinInstanceGetWorldMatrices();
    assert.equal(matrices.length, source.count);
    for (let j = 0; j < source.count; j++) {
      const expected = source.instanceMatrix.array.slice(16 * j, 16 * j + 16);
      expected[12] += 116;
      expected[13] -= 15;
      expected[14] += 188;
      assert.deepEqual(Array.from(matrices[j].m), Array.from(expected));
    }
  }
  // A turn can replace half the visible floors without changing their
  // count. A mirror then needs the entire original stack in survey order.
  const clipped = templates(scene, more, undefined, false, true);
  for (const [i, { mesh, select }] of clipped.entries()) {
    const source = more[i];
    for (const side of [0, 1]) {
      const visible = select(-110, 187, 150, { skip: (_src, j) => (j / 16) % 2 !== side });
      assert.equal(visible, Math.floor((source.count + 1 - side) / 2));
      // Babylon caches thinInstanceGetWorldMatrices on first read. Inspect
      // the actual dynamic buffers used by the colour and velocity passes.
      const { matrixData, previousMatrixData } = mesh._thinInstanceDataStorage;
      assert.equal(mesh.thinInstanceCount, visible);
      assert.deepEqual(previousMatrixData, matrixData);
      for (let j = 0; j < visible; j++) {
        const original = source.instanceMatrix.array[16 * (2 * j + side) + 13];
        assert.ok(Math.abs(matrixData[16 * j + 13] - (original - 15)) < 1e-4);
      }
    }
    assert.equal(select(-110, 187, 150, { skip: () => true }), 0);
    assert.equal(mesh.isEnabled(), false);
    assert.equal(select(-110, 187, 150), source.count);
    assert.ok(mesh.isEnabled());
    assert.equal(mesh.thinInstanceCount, source.count);
  }
  const disc = parts.find((m) => m.name === 'Grido disc');
  const batches = [];
  gridoSign(parts, (kind, g, m) => batches.push({ kind, g, m }));
  assert.deepEqual(
    batches.map((b) => b.kind),
    ['roundel', 'roundel', 'flashing', 'trim']
  );
  assert.deepEqual(
    batches.slice(0, 3).flatMap((b) => Array.from(b.g.index.array)),
    Array.from({ length: disc.geometry.attributes.position.count }, (_, i) => i)
  );
  for (const batch of batches) assert.ok(batch.m.equals(disc.matrix));
});
