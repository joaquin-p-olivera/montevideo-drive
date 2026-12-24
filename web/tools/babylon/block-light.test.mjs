import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lightCrown } from '../../src/babylon/grove.js';
import { mineralWash } from '../../src/babylon/ground.js';
import { WallBounce } from '../../src/babylon/wall-bounce.js';
import { glslChunk } from '../../src/babylon/city-material.js';
import { Constants, RawTexture } from '@babylonjs/core';
import { blockWear, blockSurface } from '../../src/babylon/block-surface.js';

test('Canopy lighting preserves the measured silhouette and alpha on both sides', () => {
  const positions = [0.1, -0.8, 0, 0.1, 0.8, 0];
  const normals = [1, 0, 0, 1, 0, 0];
  const colors = [1, 1, 1, 0.9, 1, 1, 1, 0.6];
  lightCrown({ positions, normals, colors });
  assert.deepEqual(positions, [0.1, -0.8, 0, 0.1, 0.8, 0]);
  for (const j of [0, 3]) assert.ok(Math.abs(Math.hypot(...normals.slice(j, j + 3)) - 1) < 1e-6);
  assert.ok(colors[4] > colors[0]);
  assert.equal(colors[3], 0.9);
  assert.equal(colors[7], 0.6);
});

test('Mineral wash follows dark pore columns and preserves coverage', () => {
  const data = new Uint8ClampedArray(16).fill(127);
  const grain = new Uint8ClampedArray(16).fill(125);
  grain[1] = grain[9] = 92;
  mineralWash(data, grain, 2);
  assert.ok(data[0] < data[8] && data[8] < data[4]);
  assert.equal(data[3], 127);
});

test('Only the trial widens the bounce footprint and both shaders translate for WebGL', () => {
  const source = (block) =>
    WallBounce.prototype.chunks.call({ state: { block } }, 'fragment')
      .CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION;
  assert.doesNotMatch(source(false), /sideStep/);
  assert.match(source(true), /sideStep/);
  const gl = glslChunk(source(true) + blockWear);
  assert.match(gl, /texture2D\(blockWearMap,blockUV\).r/);
  assert.doesNotMatch(gl, /textureSample|vec[234]f|: f32/);
});

test('The wear field uploads one byte per texel instead of defaulting to R32Float', (t) => {
  const original = globalThis.document;
  t.after(() => {
    if (original) globalThis.document = original;
    else delete globalThis.document;
  });
  const ctx = new Proxy(
    {},
    {
      get(_, key) {
        if (key === 'getImageData') return (x, y, w, h) => ({ data: new Uint8Array(w * h * 4) });
        if (key === 'createRadialGradient') return () => ({ addColorStop() {} });
        return () => {};
      },
    }
  );
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  const upload = t.mock.method(RawTexture, 'CreateRTexture', () => ({}));
  const city = { arrays: { curb_pos: [], curb_idx: [] } };
  blockSurface({}, { city, props: { trees: [] } });
  const [data, width, height, , , , , type] = upload.mock.calls[0].arguments;
  assert.equal(type, Constants.TEXTURETYPE_UNSIGNED_BYTE);
  assert.equal(data.byteLength, width * height);
});
