import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import test from 'node:test';
import { assetStreams } from '../../src/babylon/asset-streams.js';

test('Torino 027 carries four leaves with their panes, axles and independent lamp groups', () => {
  const bytes = gunzipSync(readFileSync(new URL('../../public/models/buceo/torino.glb.gz', import.meta.url)));
  const { parts, json } = assetStreams(Uint8Array.from(bytes).buffer);
  assert.match(json.asset.extras.license, /CC-BY-4.0/);
  assert.match(json.asset.extras.author, /FrankFkN/);
  const names = parts.map((p) => p.name);
  assert.deepEqual(names.filter((n) => /^leaf\d\d$/.test(n)).sort(), [
    'leaf00',
    'leaf01',
    'leaf10',
    'leaf11',
  ]);
  for (const name of [
    'body',
    'glass',
    'leaf00glass',
    'leaf01glass',
    'leaf10glass',
    'leaf11glass',
    'frontAxle',
    'backAxle',
    'headlights',
    'brakes',
  ])
    assert.ok(names.includes(name), name);
  // A decimated sash used to bridge the window behind the centre bay.
  // Cast from the curb through the lower pane, stopping before the seats.
  const { attributes, index } = parts.find((p) => p.name === 'body').geometry;
  const p = attributes.position.array;
  const x = (5.9 - 6.15) * 0.966,
    y = 2.01;
  function side(a, b) {
    return (p[a] - x) * (p[b + 1] - y) - (p[b] - x) * (p[a + 1] - y);
  }
  for (let k = 0; k < index.count; k += 3) {
    const a = 3 * index.array[k],
      b = 3 * index.array[k + 1],
      c = 3 * index.array[k + 2];
    if (Math.min(p[a + 2], p[b + 2], p[c + 2]) < 1.1) continue;
    const edges = [side(a, b), side(b, c), side(c, a)];
    assert.ok(!edges.every((v) => v > 0) && !edges.every((v) => v < 0), 'opaque surface across window');
  }
  let triangles = 0;
  for (const { name, geometry } of parts) {
    triangles += geometry.index.count / 3;
    const { position, uv } = geometry.attributes;
    assert.ok(
      uv.array.every((v) => v >= 0 && v <= 1),
      name
    );
    for (let i = 0; i < position.count; i++) {
      const x = position.array[3 * i];
      if (name.startsWith('leaf'))
        assert.ok(name[4] === '0' ? x > 4.38 && x < 5.59 : x < -2.95 && x > -4.13, name);
      if (name === 'headlights') assert.ok(x > 5.6);
      if (name === 'brakes') assert.ok(x < -5.5);
    }
  }
  assert.ok(triangles < 65000, String(triangles));
});

test('Steering detaches from the column without dropping triangles', async () => {
  const { extractSteering } = await import('../../src/babylon/torino-wheel.mjs');
  const bytes = gunzipSync(readFileSync(new URL('../../public/models/buceo/torino.glb.gz', import.meta.url)));
  const { parts } = assetStreams(Uint8Array.from(bytes).buffer);
  const { attributes: a, index } = parts.find((p) => p.name === 'body').geometry;
  const body = {
    indices: index.array,
    positions: a.position.array,
    normals: a.normal.array,
    uvs: a.uv.array,
  };
  const wheel = extractSteering(body);
  assert.equal(wheel.indices.length, 583 * 3);
  assert.equal(wheel.indices.length + body.indices.length, index.array.length);
  assert.ok(Math.max(...wheel.indices) < wheel.positions.length / 3);
  for (let i = 0; i < index.array.length; i += 3) {
    const flags = index.array.slice(i, i + 3).map((v) => Number(v >= 49425 && v < 49879));
    assert.equal(flags[0], flags[1]);
    assert.equal(flags[1], flags[2]);
  }
});
