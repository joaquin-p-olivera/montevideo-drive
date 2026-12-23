import * as Geo from '../../src/geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLanguage } from '@babylonjs/core';
import { coastalTerrain } from '../../src/babylon/terrain.js';
import { Estuary } from '../../src/babylon/estuary.js';
import { LandCover } from '../../src/babylon/yards.js';
import { Dunes } from '../../src/babylon/dunes.js';
import { SignBack } from '../../src/babylon/sign-back.js';

test('coast carries a continuous distance mask across sloped shoreline and leaves DTM untouched', () => {
  const nx = 51,
    ny = 51,
    w = 100,
    h = 100,
    cell = 2;
  const ground = {
    nx,
    ny,
    w,
    h,
    cell,
    flags: new Uint8Array(nx * ny),
    roofTop: new Uint8Array(nx * ny),
    height: Float32Array.from({ length: nx * ny }, (_, i) =>
      Math.floor(i / nx) < 16 + (i % nx) * 0.3 ? 0.9 : -2
    ),
  };
  const original = ground.height.slice();
  const plane = Geo.quad(w, h, nx - 1, ny - 1).rotateX(-Math.PI / 2);
  original.forEach((z, i) => plane.attributes.position.setY(i, z));
  const layers = new Map();
  coastalTerrain(plane, ground, (name, g) => layers.set(name, g));
  assert.deepEqual(ground.height, original);
  assert.ok(layers.has('sand'));
  const { color, position } = layers.get('sea').attributes;
  let dry = 0,
    deep = 0,
    mixed = 0;
  for (let k = 0; k < color.count; k++) {
    assert.ok(Math.abs(position.getY(k) + 0.05) < 1e-5);
    const r = color.getX(k);
    assert.ok(r >= 1 && r <= 1.791);
    if (r > 1.789) dry++;
    else if (r === 1) deep++;
    else mixed++;
  }
  assert.ok(Math.min(dry, deep, mixed) > 0);
});
test('surf uses world position and a shared, deterministic WebGPU clock for each tile', () => {
  const surf = Object.create(Estuary.prototype);
  surf._material = { bumpTexture: {} };
  const frame = () => {
    const values = [];
    surf.bindForSubMesh({ updateFloat2: (...args) => values.push(...args) });
    return values;
  };
  assert.ok(surf.isCompatible(ShaderLanguage.WGSL));
  surf.update(3.2, false);
  assert.deepEqual(frame(), ['surfTime', 3.2, 1]);
  assert.ok(surf._material.bumpTexture.uOffset > 0);
  surf.update(3.2, true);
  assert.ok(frame()[2] > 1);
  surf.update(0, false);
  assert.deepEqual(frame(), ['surfTime', 0, 1]);
  assert.equal(surf._material.bumpTexture.uOffset, 0);
});

test('WGSL plugins expose distinct stable class names for the Babylon effect cache', () => {
  // MaterialPluginManager builds a shader define from getClassName().
  // A shared key can bind duneGrass to a yard material after a sector change.
  const keys = [LandCover, Dunes, SignBack, Estuary].map((plugin) => plugin.prototype.getClassName());
  assert.equal(new Set(keys).size, keys.length);
  for (const key of keys) assert.match(key, /^Buceo/);
});
