import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { streetSurvey } from './street-survey.mjs';
import { assetStreams } from '../../src/babylon/asset-streams.js';
import { channel, triangles } from '../../src/babylon/surface-data.js';
import { fitRiveraWalk, retailPaving } from '../../src/babylon/fronts.js';
import { faceUp } from '../../src/street-projection.mjs';
import { walkSites, walkFrame, walkModels, loadWalkKit, replaceWalk } from '../../src/rivera-lab/walk-kit.js';
import { roadSampler } from '../../src/wheel-contact.js';
import { dampPaving } from '../../src/babylon/ground.js';

function height(g) {
  const p = g.attributes.position;
  const pos = p.array.slice();
  for (let i = 0; i < p.count; i++) {
    pos[3 * i + 1] = -p.getZ(i);
    pos[3 * i + 2] = p.getY(i);
  }
  return roadSampler({
    road_pos: pos,
    road_idx: g.index?.array ?? Array.from({ length: p.count }, (_, i) => i),
  });
}

test('the three repair footprints replace city faces at grade and keep the 49 mm cavity', async () => {
  const kit = {};
  for (const [key, path] of Object.entries(walkModels)) {
    const file = readFileSync(new URL('../../../art/technical/rivera/' + path + '.glb', import.meta.url));
    kit[key] = assetStreams(
      file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
    ).parts[0].geometry;
  }
  const {
    city: { arrays: a },
    ground,
  } = await streetSurvey();
  const p = channel(a.sidewalk_pos.slice(), 3);
  fitRiveraWalk(p);
  const idx = faceUp(p.array, a.sidewalk_idx);
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i), p.getZ(i), -p.getY(i));
  const part = triangles(p.array, idx);
  retailPaving(part, () => {});
  const grade = height(part);
  const borders = [];
  for (const site of walkSites) {
    const { world, local } = walkFrame(site);
    const { area, insert, border } = replaceWalk(part, kit, site);
    assert.ok(Math.abs(area - 6.48) < 0.0001);
    borders.push(height(border));
    const sheet = height(insert);
    const v = insert.attributes.position;
    let min = 0,
      max = 0,
      seams = 0;
    for (let i = 0; i < v.count; i++) {
      const x = v.getX(i),
        z = v.getZ(i),
        h = v.getY(i);
      const [u, w] = local(x, z, h);
      const delta = h - grade(x, -z);
      assert.ok(Number.isFinite(delta));
      min = Math.min(delta, min);
      max = Math.max(delta, max);
      if (Math.abs(u) > 1.79995 || Math.abs(w) > 0.89995) {
        assert.ok(Math.abs(delta) < 0.0001, 'seated perimeter');
        seams++;
      }
      assert.ok(ground.roadAt(x, -z) == null);
      assert.ok(!(ground.roofAt(x, -z) > 0));
    }
    assert.ok(seams > 12);
    assert.ok(min >= -0.0491 && max < 0.006);
    if (site.model === 'broken') assert.ok(Math.abs(min + 0.049) < 0.0001);
    const base = height(part);
    for (let i = 0; i < 36; i++)
      for (let j = 0; j < 18; j++) {
        const [x, , z] = world([i * 0.1 - 1.749, j * 0.1 - 0.847, 0]);
        assert.ok(Number.isFinite(sheet(x, -z)), 'no open ground');
        assert.ok(
          base(x, -z) == null && borders.every((sample) => sample(x, -z) == null),
          'no double pavement'
        );
      }
  }
  const unchanged = part.index;
  assert.equal(replaceWalk(part, kit, walkSites[0]), null);
  assert.equal(part.index, unchanged);
  const control = height(part);
  for (const [x, y] of [
    [-108.63, 187.68],
    [-107.5, 188.3],
  ]) {
    const support = [control, ...borders].map((fn) => fn(x, y)).filter(Number.isFinite);
    assert.equal(support.length, 1);
    assert.ok(Math.abs(support[0] - grade(x, y)) < 0.00001);
  }
});

test('a missing footprint leaves the survey untouched', () => {
  const surface = triangles([0, 1, 0, 0, 1, 1, 1, 1, 1], [0, 1, 2]);
  const before = surface.index;
  assert.equal(replaceWalk(surface, {}, walkSites[0]), null);
  assert.equal(surface.index, before);
});

test('insert follows the same dry, wet and restored finish as the footway', () => {
  const mat = () => ({
    albedoColor: {
      set(...v) {
        this.rgb = v;
      },
    },
  });
  const paving = mat(),
    insert = mat(),
    materials = new Map([
      ['sidewalk', paving],
      ['walk-insert', insert],
    ]);
  for (const wet of [false, true, false]) {
    dampPaving(materials, wet, true);
    assert.deepEqual(insert.albedoColor.rgb, paving.albedoColor.rgb);
    assert.equal(insert.roughness, paving.roughness);
    assert.equal(insert.environmentIntensity, paving.environmentIntensity);
  }
});

test('a failed asset leaves the entire walk kit disabled', async (t) => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'Image');
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'Image', old);
    else delete globalThis.Image;
  });
  globalThis.Image = class {
    async decode() {}
  };
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  const warning = t.mock.method(console, 'warn', () => {});
  assert.equal(await loadWalkKit(), null);
  assert.match(warning.mock.calls[0].arguments[1].message, /HTTP 404/);
});
