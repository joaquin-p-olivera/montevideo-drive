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

test('Torino GLB has independent turn lenses on all four corners, repeaters and main beams', async () => {
  const { lampGroup } = await import('../../src/babylon/torino-lights.js');
  const bytes = gunzipSync(readFileSync(new URL('../../public/models/buceo/torino.glb.gz', import.meta.url)));
  const { parts } = assetStreams(Uint8Array.from(bytes).buffer);
  const active = new Set();
  for (const {
    name,
    geometry: { attributes, index },
  } of parts) {
    if (!['headlights', 'body'].includes(name)) continue;
    const p = attributes.position.array;
    for (let i = 0; i < index.array.length; i += 3) {
      const j = index.array[i] * 3;
      const kind = lampGroup(name, p[j], p[j + 1], p[j + 2]);
      if (
        !kind ||
        !index.array
          .subarray(i, i + 3)
          .every((k) => lampGroup(name, p[k * 3], p[k * 3 + 1], p[k * 3 + 2]) === kind)
      )
        continue;
      const side = p[j + 2] < 0 ? 'left' : 'right';
      if (name === 'body') assert.equal(kind, side);
      active.add(side + ' ' + (kind === 'main' ? kind : p[j] > 5 ? 'front' : p[j] < 0 ? 'rear' : 'side'));
    }
  }
  for (const side of ['left', 'right'])
    for (const part of ['front', 'side', 'rear', 'main']) assert.ok(active.has(side + ' ' + part));
});

test('Both Torino entrances swing the leaves into the stairwell and leave the middle of the step clear', async () => {
  const { doorPose } = await import('../../src/bus-doors.js');
  const bytes = gunzipSync(readFileSync(new URL('../../public/models/buceo/torino.glb.gz', import.meta.url)));
  const { parts } = assetStreams(Uint8Array.from(bytes).buffer);
  for (const [door, jambs] of [
    [0, [10.746, 11.9]],
    [1, [1.911, 3.068]],
  ]) {
    const center = ((jambs[0] + jambs[1]) / 2 - 6.15) * 0.966;
    for (const edge of [0, 1]) {
      const pivot = (jambs[edge] - 6.15) * 0.966;
      const sign = edge ? -1 : 1;
      const rest = doorPose('diesel', door, sign, 0);
      const panes = parts.filter((part) => part.name.startsWith('leaf' + door + edge));
      for (let i = 0; i <= 100; i++) {
        const pose = doorPose('diesel', door, sign, i / 100, Math.abs(pivot - center));
        const c = Math.cos(pose.yaw),
          s = Math.sin(pose.yaw);
        let gap = Infinity,
          outer = -Infinity,
          inner = Infinity;
        for (const pane of panes) {
          const p = pane.geometry.attributes.position.array;
          for (let j = 0; j < p.length; j += 3) {
            const x = p[j] - pivot,
              z = p[j + 2] - 1.148;
            const edgeX = pivot + pose.x - rest.x + x * c + z * s;
            gap = Math.min(gap, sign * (center - edgeX));
            const worldZ = 1.148 + pose.z - rest.z - x * s + z * c;

            inner = Math.min(inner, worldZ);
            outer = Math.max(outer, worldZ);
          }
        }
        assert.ok(gap >= -0.002, 'leaves overlap ' + gap);
        assert.ok(outer < 1.23);
        if (i === 10) assert.ok(outer > 1.17);
        if (i === 50) assert.ok(inner < 0.88 && outer > 1.11);
        if (i === 100) assert.ok(gap > 0.38 && inner > 0.46 && outer < 1.12, [gap, inner, outer].join(','));
      }
    }
  }
});

test('Eight Torino services use one LED grid and keep the narrowest letters legible', async () => {
  const { destination } = await import('../../src/babylon/bus-atlas.js');
  const { services } = await import('../../src/torino-drive.mjs');
  const boards = new Set();
  const lit = new Set();
  let count = 0;
  const ctx = {
    beginPath() {},
    fill() {},
    ellipse() {
      count++;
    },
    createLinearGradient() {
      return { addColorStop() {} };
    },
    fillRect(x, y, w, h) {
      if (w > 10) return;
      assert.ok(x >= 0 && x + w <= 1024 && y >= 0 && y + h <= 192);
      lit.add(Math.round(x / w) + ',' + Math.round(y / h));
    },
  };
  for (const [i, [number, name]] of services.entries()) {
    lit.clear();
    count = 0;
    destination(ctx, i);
    assert.equal(count, 164 * 26);
    const split = number.length === 2 ? 32 : 44;
    for (const isNumber of [true, false]) {
      const rows = [...lit]
        .map((cell) => cell.split(',').map(Number))
        .filter(([x]) => (isNumber ? x < split : x >= split))
        .map(([, y]) => y);
      assert.equal(Math.min(...rows), 6);
      assert.equal(Math.max(...rows), 19);
    }
    boards.add([...lit].join('|'));
    // The centre stroke of I disappeared when 142 used four-column glyphs.
    if (number === '142' && name.startsWith('PZA')) {
      const width = (164 - 44 - 4) / name.length;
      const x = Math.round(46 + name.indexOf('I') * width) + 2;
      for (let y = 6; y < 20; y++) assert.ok(lit.has(x + ',' + y));
    }
  }
  assert.equal(boards.size, 8);
});
