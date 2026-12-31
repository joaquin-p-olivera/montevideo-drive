import { streetSurvey } from './street-survey.mjs';
import { solanoStation } from '../../src/solano.js';
import { diamantis, podium, lobbies } from '../../src/rivera-lab/diamantis.js';
import { glass, railingGlass } from '../../src/exterior.js';
import { openingMetrics, Apartment } from '../../src/babylon/apartment.js';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { floorTransforms, frontageRange } from '../../src/babylon/architecture.js';
import { arcade, furnishedLobby } from '../../src/babylon/rivera-probes.js';
import { glslChunk } from '../../src/babylon/city-material.js';
import { roomDepth, retailRoom } from '../../src/babylon/retail-room.js';

const load = (file) => readFileSync(new URL('../../public/models/buceo/rivera/' + file, import.meta.url));
const pack = load('frontages.glb');
const gltf = JSON.parse(pack.subarray(20, 20 + pack.readUInt32LE(12)));

const towers = ['diamantis725', 'diamantis606', 'diamantis568'];

test('all Blender elevations carry metric UVs, a second bake channel and surface color', () => {
  assert.equal(pack.toString('ascii', 0, 4), 'glTF');
  assert.equal(pack.readUInt32LE(8), pack.length);
  const png = load('frontages-light.png');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1024, 1024]);
  assert.equal(gltf.images, undefined);
  let triangles = 0;
  const tiers = new Set();
  for (const node of gltf.nodes) {
    const mesh = gltf.meshes[node.mesh];
    const [site, tier] = mesh.name.split('-');
    tiers.add(site + '-' + tier);
    for (const primitive of mesh.primitives) {
      const attrs = primitive.attributes;
      const n = gltf.accessors[attrs.POSITION].count;
      for (const key of ['NORMAL', 'TEXCOORD_0', 'TEXCOORD_1', 'COLOR_0']) {
        assert.equal(gltf.accessors[attrs[key]].count, n);
      }
      const uv = gltf.accessors[attrs.TEXCOORD_1];
      const view = gltf.bufferViews[uv.bufferView];
      assert.equal(uv.componentType, 5126);
      const offset = 28 + pack.readUInt32LE(12) + (view.byteOffset ?? 0) + (uv.byteOffset ?? 0);
      for (let i = 0; i < n; i++)
        for (let k = 0; k < 2; k++) {
          const v = pack.readFloatLE(offset + i * (view.byteStride ?? 8) + k * 4);
          assert.ok(v > 0 && v < 1);
        }
      triangles += (gltf.accessors[primitive.indices].count / 3) * (node.extras?.floors ?? 1);
    }
  }
  const expected = new Set(['mural-shell', 'mural-fine']);
  for (const tower of towers)
    for (const part of ['0-shell', '0-fine', '1-shell', '2-shell', 'cap-shell'])
      expected.add(tower + '_' + part);
  assert.deepEqual(tiers, expected);
  assert.ok(triangles > 0 && triangles < 120000);
  assert.ok(pack.length < 1700000);
});

function values(index) {
  const accessor = gltf.accessors[index];
  const view = gltf.bufferViews[accessor.bufferView];
  const offset = 28 + pack.readUInt32LE(12) + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const scalar = accessor.type === 'SCALAR';
  const stride = view.byteStride ?? (scalar ? 2 : 12);
  assert.equal(accessor.componentType, scalar ? 5123 : 5126);
  return Array.from({ length: accessor.count }, (_, i) => {
    const pos = offset + i * stride;
    return scalar ? pack.readUInt16LE(pos) : [0, 4, 8].map((k) => pack.readFloatLE(pos + k));
  });
}

test('glass guards form one closed perimeter per setback from podium to roof on every tower', () => {
  for (const [index, tower] of towers.entries()) {
    let floor = 20.3 - 15;
    for (const tier of [0, 1, 2]) {
      const section = tower + '_' + tier;
      const nodes = gltf.nodes.filter((n) => n.name.startsWith(section + '-'));
      const rail = nodes.find((n) => n.name.endsWith('-rail'));
      for (const node of nodes) assert.deepEqual(node.extras, rail.extras);
      const { start, pitch, floors } = rail.extras;
      assert.equal(floors, tier === 0 ? 17 : 2);
      const matrices = floorTransforms(rail.extras);
      for (let i = 0; i < floors; i++) {
        const base = matrices[16 * i + 5] * start + matrices[16 * i + 13];
        assert.ok(Math.abs(base - floor) < 1e-4);
        floor += pitch;
      }
      const primitive = gltf.meshes[rail.mesh].primitives[0];
      const points = values(primitive.attributes.POSITION);
      const indices = values(primitive.indices);
      const links = new Map();
      let length = 0;
      for (let i = 0; i < indices.length; i += 3) {
        const top = indices
          .slice(i, i + 3)
          .map((k) => points[k])
          .filter((p) => p[1] > start + 1);
        if (top.length !== 2) continue;
        const [a, b] = top;
        length += Math.hypot(a[0] - b[0], a[2] - b[2]);
        for (const [from, to] of [
          [a, b],
          [b, a],
        ]) {
          const key = (p) => [p[0].toFixed(3), p[2].toFixed(3)].join(',');
          const vertex = key(from);
          if (!links.has(vertex)) links.set(vertex, new Set());
          links.get(vertex).add(key(to));
        }
      }
      assert.ok(length > 85 && length < 155, section);
      const pending = [links.keys().next().value];
      while (pending.length) {
        const key = pending.pop();
        if (!links.has(key)) continue;
        const edges = links.get(key);
        assert.equal(edges.size, 2, section + ' at ' + key);
        pending.push(...edges);
        links.delete(key);
      }
      assert.equal(links.size, 0);
    }
    assert.ok(Math.abs(floor + 15 - [82.4, 82.2, 80][index]) < 0.01);
  }
});

test('detail drops before each independent envelope and both tiers resist boundary oscillation', () => {
  assert.equal(frontageRange('diamantis725', true, false, -98, 175), true);
  assert.equal(frontageRange('diamantis725', true, false, -98, 170), false);
  assert.equal(frontageRange('diamantis725', true, true, -98, 170), true);
  for (const tower of towers) assert.equal(frontageRange(tower, false, false, -99, 190), true);
  assert.equal(frontageRange('diamantis568', false, false, -29, 130), true);
  assert.equal(frontageRange('diamantis568', false, true, -29, 115), false);
  assert.equal(frontageRange('mural', false, false, -117, 85), false);
  assert.equal(frontageRange('mural', false, true, -117, 85), true);
});

test('the old room depth and both corner clearances survive the new shop lighting', () => {
  for (const w of [1.22, 2.16]) {
    assert.equal(roomDepth(true, w, true), roomDepth(true, w, false));
  }
  assert.equal(roomDepth(true, 2.6, false), 0.98);
  assert.equal(roomDepth(false, 2.98, false), 1.86);
  for (const [type, cell, w] of [
    ['grido', 4, 2.96],
    ['express', 3, 1.76],
    ['grocery', 2, 2.61],
  ]) {
    let far = 0,
      low = 1,
      high = 1;
    const face = (kind, shade, ...points) => {
      for (const [x, y, d, u, v, light = 1] of points) {
        assert.ok([x, y, d, u, v, light].every(Number.isFinite));
        assert.ok(x >= -0.001 && x <= w + 0.001);
        far = Math.max(far, -d);
        low = Math.min(low, light);
        high = Math.max(high, light);
      }
    };
    retailRoom(
      face,
      (x, y, d) => [x, y, d, 0, 0],
      () => {},
      type,
      cell,
      w,
      2.12,
      5,
      true,
      true
    );
    assert.equal(far, roomDepth(type === 'grocery', w, true));
    assert.ok(low < 0.5 && high > 1.2);
  }
});

test('the intermediate lobby plane translates to the WebGL dialect', () => {
  const shader = glslChunk(furnishedLobby);
  assert.match(shader, /inner<hit/);
  assert.match(shader, /room\+=mix\(.*glow.*skyShare\)/);
  assert.match(glslChunk(arcade), /room\+=vec3\(.*\)\*glow/);
  assert.doesNotMatch(arcade, /skyShare/);
  assert.doesNotMatch(shader, /vec[234]f|let |var |fragmentInputs\.|uniforms\./);
});

test('each apartment has constant metric bounds on all four vertices, including setback floors', () => {
  const sites = new Set();
  for (const mesh of gltf.meshes) {
    for (const primitive of mesh.primitives) {
      if (gltf.materials[primitive.material].name !== 'Rivera room') continue;
      sites.add(mesh.name.split(/[-_]/)[0]);
      const xyz = Float32Array.from(values(primitive.attributes.POSITION).flat());
      const profile = openingMetrics(xyz);
      for (let i = 0; i < profile.length; i += 12) {
        assert.ok(profile[i] > 0 && profile[i + 1] > 0);
        assert.ok(profile[i + 2] >= 0 && profile[i + 2] <= 1);
        for (let k = 3; k < 12; k++) assert.equal(profile[i + k], profile[i + (k % 3)]);
      }
    }
  }
  for (const tower of towers) assert.ok(sites.has(tower));
  assert.throws(() => openingMetrics(new Float32Array(12)));
  const shader = Apartment.prototype.chunks('fragment').CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION;
  assert.doesNotMatch(glslChunk(shader), /vec[234]f|let |var |fragmentInputs\.|uniforms\./);
});

test('all five Rivera spans share the fascia and expose the lower windows without street steps', () => {
  for (let i = 0; i < lobbies.length * 2 - 1; i++) {
    const tower = i % 2 === 0;
    const [x, y, a, b] = lobbies.flat().slice(2 * i, 2 * i + 4);
    const w = Math.hypot(a - x, b - y);
    const pieces = [];
    const build = tower ? diamantis : podium;
    build(
      (...p) => pieces.push(p),
      () => {},
      w
    );
    const fascia = pieces.find(
      ([, h, , width, height, , , finish]) => finish === 0 && width === w && h === -1.2 && h + height === 0
    );
    assert.ok(fascia);
    assert.ok(pieces.filter(([, h, , , , , color]) => h < -1.2 && color === glass).length >= 3);
    assert.ok(pieces.every(([, h, d, , , depth]) => h >= 0 || d + depth / 2 < 1.2));
    if (!tower) {
      assert.ok(pieces.some(([, h, , width, , , color]) => h === 0 && width === w && color === railingGlass));
      continue;
    }
    const pane = pieces.find(([, h, , width, , , color]) => h === 0 && width === w && color === glass);
    assert.ok(pane && pane[4] >= 4.8);
    assert.equal(pane[2] + pane[5] / 2, 0.77);
    // Only thin mullions and transoms may project in front of the ray surface.
    for (const [, h, d, width, height, depth] of pieces) {
      if (h + height <= 0.05 || h >= 4.8 || d + depth / 2 <= 0.77) continue;
      assert.ok(Math.min(width, height) < 0.08 && d + depth / 2 < 0.9);
    }
  }
});

test('Solano arcade shader faces the street and catches all five surveyed panes', async () => {
  const { details } = await streetSurvey();
  const panes = details.find((mesh) => mesh.userData.shopOpenings).userData.shopOpenings;
  const [, normal] = arcade.match(/let outside: vec2f = vec2f\(0\.,(-?1)\.\)/);
  const selected = [];
  for (const {
    position: [x, y, z],
    width,
    height,
  } of panes) {
    const [s, t] = solanoStation(x, -z);
    if (s < 125 || s >= 156 || Math.abs((t - 11.1) * Number(normal) - 0.088) >= 0.055) continue;
    assert.ok(t < 11.1 && Math.abs(y - 14.8 - 2.365) < 0.001);
    assert.equal(width, 5.86);
    assert.equal(height, 4.55);
    selected.push(Math.round(s * 10));
  }
  assert.deepEqual(selected, [1281, 1343, 1405, 1467, 1529]);
});
