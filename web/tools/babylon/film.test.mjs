import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  filmProfile,
  filmCube,
  estuaryHaze,
  centerSun,
  groups,
  spreadLight,
} from '../../src/babylon/film.js';
const parse = (query) => filmProfile(new URLSearchParams(query));
test('Film can isolate and disable individual groups without changing Street', () => {
  assert.equal(parse('rivera=street&filmOnly=sky'), null);
  assert.equal(parse(''), null);
  assert.equal(groups.length, 8);
  assert.ok(Object.values(parse('rivera=film')).every(Boolean));
  const selected = parse('rivera=film&filmOnly=glass,trees&filmOff=trees');
  assert.deepEqual(
    groups.filter((k) => selected[k]),
    ['glass']
  );
});
test('The grading cube has a monotone neutral axis and correct RGB slice order', () => {
  const lut = filmCube();
  assert.equal(lut.length, 32 ** 3 * 4);
  const rgb = (x, y, z) => lut.slice(4 * (x + 32 * y + 1024 * z), 4 * (x + 32 * y + 1024 * z) + 3);
  for (let i = 1; i < 32; i++) assert.ok(rgb(i, i, i).every((c, k) => c > rgb(i - 1, i - 1, i - 1)[k]));
  for (const [i, primary] of [
    [31, 0, 0],
    [0, 31, 0],
    [0, 0, 31],
  ].entries())
    assert.ok(rgb(...primary)[i] > 210);
  assert.ok(rgb(0, 0, 0)[2] > rgb(0, 0, 0)[0]);
  assert.ok(rgb(31, 31, 31)[0] > rgb(31, 31, 31)[2]);
});

import { filmTexture } from '../../src/babylon/film.js';
import { readFileSync } from 'node:fs';
test('Only the five matched scans take the native 2K path', () => {
  for (const scan of [
    'asphalt_02_diff',
    'asphalt_02_nor',
    'brick_wall_02_diff',
    'clay_plaster_diff',
    'concrete_pavement_diff',
  ]) {
    const path = filmTexture('./textures/' + scan + '_1k.jpg');
    const data = readFileSync(new URL('../../public/' + path, import.meta.url));
    const frame = data.indexOf(Buffer.from([255, 192]));
    assert.ok(frame > 0);
    assert.deepEqual([data.readUInt16BE(frame + 5), data.readUInt16BE(frame + 7)], [2048, 2048]);
  }
  assert.equal(filmTexture('./textures/fractures.png'), './textures/fractures.png');
  assert.equal(filmTexture(null), null);
});
test('Diffuse transport respects roof barriers, row boundaries and crown coverage', () => {
  const data = new Uint8Array(32);
  data.set([190, 60, 0, 113], 12);
  const spread = spreadLight({
    nx: 4,
    ny: 2,
    height: new Float32Array(8),
    roofTop: [0, 0, 0, 0, 0, 0, 0, 8],
  });
  spread(data);
  assert.ok(data[8] > data[9] && data[9] > 0);
  assert.equal(data[15], 113);
  assert.equal(data[16], 0);
  assert.equal(data[28], 0);
  assert.equal(data[4], 0);
});
test('The shadow camera stays on its light-space texel grid across world metre boundaries', () => {
  const direction = {
    x: 0.48,
    y: -0.8,
    z: 0.36,
    scaleToRef(k, p) {
      for (const a of ['x', 'y', 'z']) p[a] = this[a] * k;
    },
  };
  const position = {};
  const light = { position, direction, shadowFrustumSize: 88 };
  for (const n of [0.49, 0.51, 50.8, -25]) {
    centerSun(light, { x: n, y: 3.24, z: 0.1 }, 2560);
    const { x, y, z } = position;
    for (const coord of [0.6 * x - 0.8 * z, 0.64 * x + 0.6 * y + 0.48 * z]) {
      const px = (coord * 2560) / 88;
      assert.ok(Math.abs(px - Math.round(px)) < 1e-9);
    }
  }
});

import { pavementField } from '../../src/babylon/rain-field.js';
test('Only shallow water loses mirror response, leaving paint and dry texels intact', () => {
  const input = [64, new Uint8Array(64 * 64 * 4).fill(196), new Uint8Array(64 * 64 * 4)];
  const base = pavementField(...input);
  const pooled = pavementField(...input, true);
  assert.deepEqual(pooled.dry, base.dry);
  assert.deepEqual(pooled.paint, base.paint);
  let full = 0,
    matte = 0;
  for (let i = 0; i < base.wet.length; i += 4) {
    assert.ok(pooled.wet[i + 1] >= base.wet[i + 1]);
    assert.ok(pooled.wet[i + 2] <= base.wet[i + 2]);
    if (pooled.wet[i + 2] === 60) full++;
    if (pooled.wet[i + 1] > 165) matte++;
  }
  assert.ok(full && matte);
});

import { solar } from '../../src/babylon/solar.js';
test('A low sun keeps a blue-grey estuary and leaves the night fog intact', () => {
  const scene = { fogColor: { r: 0.72, g: 0.74, b: 0.68 } };
  const sunset = solar(18.75);
  estuaryHaze(scene, sunset);
  const { r, g, b } = scene.fogColor;
  assert.ok(b > g && g > r && scene.fogDensity < sunset.density);
  const night = solar(21.5);
  const previous = { ...scene.fogColor };
  estuaryHaze(scene, night);
  assert.deepEqual(scene.fogColor, previous);
  assert.equal(scene.fogDensity, night.density);
});
test('Volume inherits Film and leaves the earlier Street comparison intact', () => {
  assert.deepEqual(parse('rivera=volume'), parse('rivera=film'));
  assert.equal(parse('rivera=volume&filmOff=glass').glass, false);
});
