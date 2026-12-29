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

test('Five equal passenger windows have clear glass above a continuous belt', () => {
  const bytes = gunzipSync(readFileSync(new URL('../../public/models/buceo/torino.glb.gz', import.meta.url)));
  const { parts } = assetStreams(Uint8Array.from(bytes).buffer);
  // Cast from the curb and stop at the inner seal. Mesh reduction must not
  // leave an opaque triangle across a pane or bring back the old sign box.
  function probe(name) {
    const { attributes, index } = parts.find((part) => part.name === name).geometry;
    const p = attributes.position.array;
    return (x, y) => {
      const side = (a, b) => (p[a] - x) * (p[b + 1] - y) - (p[b] - x) * (p[a + 1] - y);
      const hits = [];
      for (let k = 0; k < index.count; k += 3) {
        const a = 3 * index.array[k],
          b = 3 * index.array[k + 1],
          c = 3 * index.array[k + 2];
        if (Math.min(p[a + 2], p[b + 2], p[c + 2]) < 1.14) continue;
        const i = side(b, c),
          j = side(c, a),
          l = side(a, b);
        if (Math.min(i, j, l) * Math.max(i, j, l) < 0 || Math.abs(i + j + l) < 1e-9) continue;
        hits.push((i * p[a + 2] + j * p[b + 2] + l * p[c + 2]) / (i + j + l));
      }
      return hits;
    };
  }
  const glass = probe('glass'),
    body = probe('body');
  for (let bay = 0; bay < 5; bay++) {
    const center = (3.19 + (bay + 0.5) * 1.495 - 6.15) * 0.966;
    for (const dx of [-0.6, -0.28, 0.31, 0.6]) {
      const x = center + dx;
      for (const y of [2.03, 2.28, 2.53, 2.81]) {
        const pane = glass(x, y);
        assert.equal(pane.length, 1, 'missing or doubled glass in bay ' + bay);
        // Allow the interior handrails and seat backs behind the glass.
        assert.ok(
          body(x, y).every((z) => z < pane[0] - 0.03),
          'blocked glass in bay ' + bay
        );
      }
      const belt = body(x, 1.645);
      assert.equal(belt.filter((z) => z > 1.22).length, 1);
      assert.ok(Math.abs(Math.max(...belt) - 1.233) < 0.002);
    }
    assert.ok(body(center, 2.4).length, 'missing crossbar');
  }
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
    const flags = index.array.slice(i, i + 3).map((v) => Number(v >= 46332 && v < 46786));
    assert.equal(flags[0], flags[1]);
    assert.equal(flags[1], flags[2]);
  }
});

test('Torino GLB has independent turn lenses, repeaters, main beams and an inset instrument strip', async () => {
  const { lampGroup } = await import('../../src/babylon/torino-lights.js');
  const bytes = gunzipSync(readFileSync(new URL('../../public/models/buceo/torino.glb.gz', import.meta.url)));
  const { parts } = assetStreams(Uint8Array.from(bytes).buffer);
  const active = new Set();
  let instrumentTriangles = 0;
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
      if (kind === 'instruments') {
        instrumentTriangles++;
        continue;
      }
      const side = p[j + 2] < 0 ? 'left' : 'right';
      if (name === 'body') assert.equal(kind, side);
      active.add(side + ' ' + (kind === 'main' ? kind : p[j] > 5 ? 'front' : p[j] < 0 ? 'rear' : 'side'));
    }
  }
  assert.equal(instrumentTriangles, 2);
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
  const { services } = await import('../../src/bus-drive.mjs');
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

test('BYD and Torino use dipped green beams, level blue beams and automatic dimming', async () => {
  const { dashHeadlamp } = await import('../../src/babylon/torino-lights.js');
  function draw(mode, power) {
    const rays = [];
    let start;
    const ctx = {
      save() {},
      restore() {},
      translate() {},
      scale() {},
      beginPath() {},
      arc() {},
      closePath() {},
      stroke() {},
      moveTo(x, y) {
        start = y;
      },
      lineTo(x, y) {
        rays.push(y - start);
      },
    };
    dashHeadlamp(ctx, mode, power, 48, 1);
    assert.ok(rays.length > 0);
    return { color: ctx.strokeStyle, rays };
  }
  const low = draw('baja', 1);
  const high = draw('alta', 1);
  assert.equal(low.color, '#6afb94');
  assert.equal(high.color, '#55baff');
  assert.ok(low.rays.every((slope) => slope > 0));
  assert.ok(high.rays.every((slope) => slope === 0));
  assert.deepEqual(draw('auto', 1), low);
  assert.deepEqual(draw('auto', 0), draw('apagada', 0));
  assert.notEqual(draw('apagada', 0).color, low.color);
});
