import test from 'node:test';
import assert from 'node:assert/strict';
import { shopFittings } from '../../src/babylon/corner-shop.js';
import { canopyProfile } from '../../src/babylon/grove.js';
import { filmProfile } from '../../src/babylon/film.js';
import { NullEngine, PBRMaterial, Scene, Texture, ShaderLanguage } from '@babylonjs/core';
import { cornerFinish, wearLayer } from '../../src/babylon/corner-finish.js';
import { glslChunk } from '../../src/babylon/city-material.js';

test('showcase retains Volume effect controls without changing a normal launch', () => {
  assert.equal(filmProfile(new URLSearchParams()), null);
  assert.deepEqual(
    filmProfile(new URLSearchParams('rivera=showcase&filmOff=sky')),
    filmProfile(new URLSearchParams('rivera=volume&filmOff=sky'))
  );
});

test('fittings stay beneath the existing returns and avoid the measured centre display', () => {
  const printed = [];
  const sides = new Set();
  shopFittings(
    (side, kind, color, x, y, z, w, h, d) => {
      assert.ok([color, x, y, z, w, h, d].every(Number.isFinite));
      assert.ok(w > 0 && h > 0 && d > 0);
      assert.ok(z + d / 2 <= 0.81);
      sides.add(side);
    },
    (cell, x, y, z, w, h) => {
      assert.ok(x + w / 2 < 11.85 || x - w / 2 > 14.6);
      assert.ok(y - h / 2 > 0.4 && y + h / 2 < 2.8 && z < 0.25);
      printed.push(cell);
    }
  );
  assert.deepEqual(printed, [0, 1, 2, 3]);
  assert.equal(sides.size, 2);
});

test('weathering remains local and translates into both shader dialects', () => {
  assert.equal(wearLayer('sky'), null);
  for (const kind of [
    'sidewalk',
    'road',
    'road_concrete',
    'curb',
    'trim',
    'lime',
    'brick',
    'plaster',
    'wall',
  ]) {
    const source = wearLayer(kind);
    assert.match(source, /vicinity/);
    assert.doesNotMatch(glslChunk(source), /vec[234]f|fragmentInputs\.|let |var |\bselect\(/);
  }
});

test('sprays share a stable envelope and keep the trunk anchor', () => {
  const p = [0, 0, 0, 0.55, 0.35, -0.32, 0.55, 0.35, -0.32];
  canopyProfile({ positions: p });
  assert.deepEqual(p.slice(0, 3), [0, 0, 0]);
  assert.deepEqual(p.slice(3, 6), p.slice(6));
  assert.ok(p[3] > 0.55 && p[3] <= 0.55 * 1.26);
});

test('Rivera uses one shared linear field for lighting and keeps the glass clear of mineral relief', () => {
  const engine = new NullEngine();
  try {
    const scene = new Scene(engine);
    const field = new Texture(null, scene);
    const texture = (url) => {
      assert.equal(url, './textures/rivera/minerals.jpg');
      return field;
    };
    for (const kind of ['road', 'sidewalk', 'brick']) {
      const mat = new PBRMaterial(kind, scene);
      cornerFinish(mat, texture);
      const plugin = mat.pluginManager.getPlugin('Rivera weathering');
      const active = [];
      plugin.getActiveTextures(active);
      assert.equal(active.length, 1);
      assert.equal(active[0], field);
      assert.equal(field.gammaSpace, false);
      const slots = [];
      plugin.getSamplers(slots);
      plugin.bindForSubMesh({
        setTexture(key, map) {
          assert.deepEqual(slots, [key]);
          assert.equal(map, field);
        },
      });
      const code = plugin.getCustomCode('fragment', ShaderLanguage.GLSL);
      assert.match(code.CUSTOM_FRAGMENT_DEFINITIONS, /uniform sampler2D mineralField/);
      const before = code.CUSTOM_FRAGMENT_BEFORE_LIGHTS;
      assert.equal(before.match(/texture2D\(mineralField,/g).length, 2);
      assert.match(before, /surfaceAlbedo/);
      assert.match(before, /normalW=normalize/);
      assert.doesNotMatch(before, /textureSample|\.vPositionW|sin\(/);
    }
    const glass = new PBRMaterial('shop-glass', scene);
    cornerFinish(glass, () => assert.fail('unexpected mineral load'));
    assert.equal(glass.pluginManager.getPlugin('Rivera weathering'), null);
  } finally {
    engine.dispose();
  }
});
