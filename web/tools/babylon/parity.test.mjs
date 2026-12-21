import test from 'node:test';
import assert from 'node:assert/strict';
import { Matrix4 } from 'three';
import { readFileSync } from 'node:fs';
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
test('survey adapter preserves individual transforms, vertices and triangle counts', (t) => {
  canvas(t);
  globalThis.HTMLCanvasElement = class {};
  t.after(() => delete globalThis.HTMLCanvasElement);
  const file = (name) => readFileSync(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
  const city = decodeCity(JSON.parse(file('city.json')), file('city.b64.txt'));
  const props = JSON.parse(file('props.json'));
  const ground = new Ground(city);
  const details = solanoDetails(city, ground);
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
    let triangles = 0;
    survey(
      [mesh],
      (kind, g, m) => {
        assert.deepEqual(g.attributes.position.array, source.attributes.position.array, mesh.name);
        triangles += (g.index?.count ?? g.attributes.position.count) / 3;
        if (kind !== 'display') matrices.push(m.clone());
      },
      false,
      { integral: true }
    );
    const n = mesh.isInstancedMesh ? mesh.count : 1;
    assert.equal(matrices.length, n, mesh.name);
    assert.equal(triangles, ((source.index?.count ?? source.attributes.position.count) * n) / 3, mesh.name);
    for (let i = 0; i < n; i++) {
      const m = new Matrix4();
      if (mesh.isInstancedMesh) mesh.getMatrixAt(i, m);
      else m.copy(mesh.matrix);
      assert.ok(matrices[i].equals(m), mesh.name + ' #' + i);
    }
    count += n;
  }
  t.diagnostic(count + ' individual survey transforms checked');
  assert.ok(count > 2000);
});
