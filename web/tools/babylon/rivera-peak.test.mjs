import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { surfaceScan } from '../../src/babylon/ground.js';
import { probeAtlas, lobby } from '../../src/babylon/rivera-probes.js';
import { glslChunk } from '../../src/babylon/city-material.js';
import { irradianceField } from '../../src/irradiance-field.mjs';

test('4K maps keep the lower-cost profile independent and preserve the shared ORM source', () => {
  for (const name of ['asphalt_02_diff_1k.jpg', 'asphalt_02_nor_1k.jpg']) {
    assert.equal(surfaceScan(name, false, true), name);
    assert.match(surfaceScan(name, true, false), /film\/.+_2k.jpg$/);
    const path = surfaceScan(name, true, true);
    assert.match(path, /peak\/.+_4k.jpg$/);
    const jpg = readFileSync(new URL('../../public/textures/' + path, import.meta.url));
    const frame = jpg.indexOf(Buffer.from([255, 192]));
    assert.ok(frame > 0);
    assert.equal(jpg.readUInt16BE(frame + 5), 4096);
    assert.equal(jpg.readUInt16BE(frame + 7), 4096);
  }
  assert.equal(surfaceScan('asphalt_02_rough_1k.jpg', true, true), 'asphalt_02_rough_1k.jpg');
});

function grid(n) {
  return {
    w: n,
    h: n,
    nx: n,
    ny: n,
    cell: 1,
    roofTop: new Float32Array(n * n),
    height: new Float32Array(n * n),
  };
}

test('the cylindrical probe retains the sky on misses and the first opaque surface on hits', () => {
  const ground = grid(24);
  const data = new Uint8Array(24 * 24 * 4);
  const sample = () => probeAtlas(ground, data, [[116, 188]]);
  const pixel = (image, x, y) => Array.from(image.slice(4 * (y * 256 + x), 4 * (y * 256 + x + 1)));
  const sky = sample();
  assert.equal(pixel(sky, 128, 45)[3], 0);
  assert.equal(pixel(sky, 128, 0)[3], 255);
  for (let y = 0; y < 24; y++) data.set([12, 0, 240, 128], 4 * (24 * y + 15));
  const wall = sample();
  const [red, green, , alpha] = pixel(wall, 128, 45);
  assert.equal(alpha, 255);
  assert.ok(red > green);
  assert.equal(pixel(wall, 0, 45)[3], 0);
  data.set([0, 0, 1, 9], 4 * (24 * 12 + 14));
  assert.deepEqual(pixel(sample(), 128, 45), [18, 38, 15, 255]);
});

test('oblique courtyard rays stop at the grid edge and transfer no sun at night', () => {
  const g = grid(40);
  const i = 20 * g.nx + 20;
  g.roofTop[i + 11 + 6 * g.nx] = 22;
  const old = irradianceField(g, [], null, true);
  const next = irradianceField(g, [], null, true, true);
  for (const field of [old, next]) field.update({ x: -0.7, y: 0.6, z: -0.35 });
  assert.ok(next.data[4 * i] > old.data[4 * i]);
  assert.equal(next.data[4 * (20 * g.nx)], old.data[4 * (20 * g.nx)]);
  next.update({ x: 0, y: -0.1, z: 1 });
  assert.ok(next.data.every((v, j) => j % 4 === 3 || v === 0));
});

test('the lobby has bounded ray divisions and translates to GLSL', () => {
  const glsl = glslChunk(lobby);
  assert.match(glsl, /max\(\.08,dot/);
  assert.equal(glslChunk('atan2(y,x)'), 'atan(y,x)');
  assert.doesNotMatch(glsl, /let |var |vec[234]f|fragmentInputs\.|uniforms\./);
});

test('building glass and vehicle paint share a probe atlas, with interior mapping on windows alone', async () => {
  const { NullEngine, Scene, PBRMaterial, ShaderLanguage } = await import('@babylonjs/core');
  const { installProbes } = await import('../../src/babylon/rivera-probes.js');
  const engine = new NullEngine();
  try {
    const scene = new Scene(engine);
    const window = new PBRMaterial('window', scene);
    const paint = new PBRMaterial('GT paint', scene);
    const road = new PBRMaterial('road', scene);
    const g = grid(480);
    installProbes(scene, g, new Uint8Array(g.nx * g.ny * 4));
    const plugins = [window, paint].map((mat) => mat.pluginManager.getPlugin('Local street radiance'));
    const textures = [];
    for (const plugin of plugins) {
      plugin.getActiveTextures(textures);
      const code = plugin.getCustomCode('fragment', ShaderLanguage.GLSL);
      assert.match(code.CUSTOM_FRAGMENT_DEFINITIONS, /uniform sampler2D riveraProbe/);
      const body = code.CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION;
      assert.match(body, /atan\(/);
      assert.doesNotMatch(body, /atan2\(|textureSample|vec[234]f|uniforms\.|fragmentInputs\./);
      assert.equal(body.includes('downlight'), plugin === plugins[0]);
    }
    assert.equal(textures[0], textures[1]);
    assert.equal(road.pluginManager.getPlugin('Local street radiance'), null);
  } finally {
    engine.dispose();
  }
});
