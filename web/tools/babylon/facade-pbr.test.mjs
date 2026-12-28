import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeCity, Ground } from '../../src/data.js';
import { solanoDetails } from '../../src/solano.js';
import { neighborhood } from '../../src/babylon/neighborhood.js';
import { NullEngine, PBRMaterial, Scene, ShaderLanguage } from '@babylonjs/core';
import { finishFacade } from '../../src/babylon/facade-pbr.js';
import { shopType, photoBay, cornerBay } from '../../src/babylon/facade-shops.js';
import { displayBays } from '../../src/rivera-lab/display.js';
import { cellUV } from '../../src/babylon/facade-atlas.js';

test('The integral facade pass preserves the registered shops and extends real wall cuts across Buceo', () => {
  const read = (file) => readFileSync(new URL('../../public/assets/' + file, import.meta.url), 'utf8');
  const city = decodeCity(JSON.parse(read('city.json')), read('city.b64.txt'));
  const ground = new Ground(city);
  const original = city.arrays.wall_pos.slice();
  const document = globalThis.document,
    Path2D = globalThis.Path2D;
  // Canvas pixels are checked by the WebGPU captures. Inspect the geometry
  // and atlas coordinates here, without loading any renderer or photos.
  const context = {
    measureText: (text) => ({ width: text.length * 48 }),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  globalThis.Path2D = class {};
  globalThis.document = {
    createElementNS: () => ({ addEventListener() {} }),
    createElement: () => ({
      getContext: () => new Proxy({ ...context }, { get: (c, k) => c[k] ?? (() => {}) }),
    }),
  };
  try {
    const details = solanoDetails(city, ground);
    const shops = details.find((m) => m.userData.shopOpenings).userData.shopOpenings;
    const shelving = displayBays(shops),
      types = {};
    for (const [i, shop] of shops.entries()) {
      const type = shelving[i] ? 'groceries' : shopType(shop);
      if (type) types[type] = (types[type] || 0) + 1;
    }
    assert.deepEqual(types, { pharmacy: 5, groceries: 6, frost: 2, express: 1, grido: 1 });
    assert.equal(shops.filter((shop, i) => shelving[i] && photoBay(shop)).length, 1);
    const corners = shops.filter((shop, i) => shelving[i] && cornerBay(shop));
    assert.equal(corners.length, 1);
    assert.equal(photoBay(corners[0]), false);
    assert.equal(cornerBay({ ...corners[0], position: shops[0].position }), false);
    const maps = new Map();
    let triangles = 0,
      paneVertices = 0,
      paneTriangles = 0;
    const stats = neighborhood(
      city,
      ground,
      details,
      (kind, geo, m, tint, map) => {
        const { normal, position, uv } = geo.attributes;
        triangles += geo.index.count / 3;
        assert.ok(position.count <= 65536);
        for (const attribute of Object.values(geo.attributes))
          assert.ok(attribute.array.every(Number.isFinite));
        const n = normal.array;
        for (let i = 0; i < n.length; i += 3) assert.ok(Math.hypot(n[i], n[i + 1], n[i + 2]) > 0.999);
        if (!map) return;
        // Each staging block must reuse the same texture for this material.
        if (maps.has(kind)) assert.equal(map, maps.get(kind));
        maps.set(kind, map);
        if (kind === 'tower') return;
        assert.ok(uv.array.every((x) => x > 0 && x < 1));
        if (kind === 'residential-pane') {
          paneVertices += position.count;
          paneTriangles += geo.index.count / 3;
        }
      },
      Infinity,
      true
    );
    assert.equal(stats.shopBays, 15);
    assert.equal(maps.size, 3);
    assert.ok(stats.recessedFronts > 900 && stats.openings > 2300 && stats.slabEdges > 400);
    const quads = stats.openings + stats.slidingDoors;
    assert.ok(stats.upperPaneTriangles > 0);
    assert.equal(paneVertices, 4 * quads + 3 * stats.upperPaneTriangles);
    assert.equal(paneTriangles, 2 * quads + stats.upperPaneTriangles);
    console.info('Buceo facade triangles', triangles, 'including upper panes', stats.upperPaneTriangles);
    assert.ok(triangles < 225000);
    assert.deepEqual(city.arrays.wall_pos, original);
  } finally {
    if (document === undefined) delete globalThis.document;
    else globalThis.document = document;
    if (Path2D === undefined) delete globalThis.Path2D;
    else globalThis.Path2D = Path2D;
  }
});

test('Atlas gutters, linear roughness, and PBR isolation', () => {
  const centers = new Set();
  for (let cell = 0; cell < 8; cell++) {
    const [x, y] = cellUV(cell, 0, 0),
      [X, Y] = cellUV(cell, 1, 1);
    assert.ok(x > 0 && y > 0 && X < 1 && Y < 1 && X - x < 0.25 && Y - y < 0.5);
    centers.add(cellUV(cell, 0.5, 0.5).join(','));
  }
  assert.equal(centers.size, 8);
  const texture = (path) => ({ path, gammaSpace: true });
  const road = {},
    wall = {};
  finishFacade(road, 'road', texture);
  assert.deepEqual(road, {});
  finishFacade(wall, 'wall', texture);
  assert.equal(wall.metallicTexture.gammaSpace, false);
  assert.equal(wall.useRoughnessFromMetallicTextureGreen, true);
  assert.equal(wall.useRoughnessFromMetallicTextureAlpha, false);
  assert.ok(readFileSync(new URL('../../public/' + wall.metallicTexture.path, import.meta.url)).length > 0);
});

test('tower lighting stays inside existing glazing and repeats over 32 storeys', () => {
  const previous = globalThis.document;
  function mask() {
    const rectangles = [];
    const ctx = {
      fillRect(x, y, w, h) {
        rectangles.push([this.fillStyle, x, y, w, h]);
      },
    };
    globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
    const mat = { albedoColor: { set() {} }, albedoTexture: { wrapU: 1, wrapV: 1 } };
    finishFacade(mat, 'tower', (canvas) => ({ canvas }));
    const texture = mat.emissiveTexture;
    assert.equal(texture.wrapU, 1);
    assert.equal(texture.wrapV, 1);
    assert.equal(16 / texture.uScale, 32);
    assert.equal(2 / texture.vScale, 32);
    assert.equal(texture.canvas.width, 256);
    assert.equal(texture.canvas.height, 512);
    return rectangles;
  }
  try {
    const records = mask();
    assert.deepEqual(records, mask());
    assert.deepEqual(records.shift(), ['#000000', 0, 0, 256, 512]);
    const panes = records.filter((r) => r[4] === 6);
    assert.ok(panes.length > 100 && panes.length < 350);
    for (const [, x, y, w, h] of records) {
      assert.ok(x % 8 >= 1 && (x % 8) + w <= 7);
      assert.ok(y % 16 >= 4 && (y % 16) + h <= 11);
    }
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test('Ta-Ta projects the rib period in both renderers without allocating relief maps', (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const material = new PBRMaterial('sheet', new Scene(engine));
  finishFacade(material, 'folded-sheet', () => assert.fail('Unexpected texture allocation'));
  const sheet = material.pluginManager.getPlugin('Sheet projection');
  const attributes = ['position', 'normal'];
  sheet.getAttributes(attributes);
  sheet.getAttributes(attributes);
  assert.deepEqual(attributes, ['position', 'normal', 'uv']);
  for (const lang of [ShaderLanguage.WGSL, ShaderLanguage.GLSL]) {
    const vertex = sheet.getCustomCode('vertex', lang).CUSTOM_VERTEX_UPDATE_WORLDPOS;
    const pixel = sheet.getCustomCode('fragment', lang).CUSTOM_FRAGMENT_BEFORE_LIGHTS;
    assert.doesNotMatch(vertex, /worldPos|positionUpdated/);
    assert.match(pixel, /fwidth\(sheetPhase\)/);
    if (lang === ShaderLanguage.GLSL)
      assert.doesNotMatch(
        vertex + pixel,
        /\blet\b|f32|vec3f|vertexOutputs\.|vertexInputs\.|fragmentInputs\./
      );
  }
});
