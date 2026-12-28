import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { createAvatar } from '../../src/foot-avatar.mjs';
import { syncAvatar } from '../../src/babylon/explore.js';
import { assetStreams, glbAccessors } from '../../src/babylon/asset-streams.js';
import { decodeSkin, nearWalkers } from '../../src/babylon/people.js';
import { parapet } from '../../src/babylon/edge-volume.js';

function model(name) {
  const data = gunzipSync(
    readFileSync(new URL('../../public/models/buceo/' + name + '.glb.gz', import.meta.url))
  );
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
}
function world(t) {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  return scene;
}
test('Skins match the live hierarchy, reject broken influences and stay out of static assets', () => {
  for (const key of ['runner', 'resident', 'commuter']) {
    const buffer = model(key);
    const skin = decodeSkin(buffer);
    assert.equal(skin.bones.length, 14);
    assert.ok(skin.data.indices.length / 3 < (key === 'runner' ? 37000 : 28000));
    assert.throws(() => assetStreams(buffer, true), /baked transforms/);
    const { read, json } = glbAccessors(buffer);
    read(json.meshes[0].primitives[0].attributes.JOINTS_0).array[0] = 255;
    assert.throws(() => decodeSkin(buffer), /Invalid joint/);
  }
});
test('One skinned player follows the GE skeleton through stance, sprint and a turn', (t) => {
  const scene = world(t);
  const avatar = createAvatar();
  const sync = syncAvatar(scene, avatar.mesh, null, decodeSkin(model('runner')));
  assert.deepEqual(scene.meshes.map((m) => m.name).sort(), ['Buceo runner', 'foot-contact']);
  const mesh = scene.getMeshByName('Buceo runner');
  const { skeleton } = mesh;
  const pose = (speed, heading) => {
    avatar.update(
      { speed, heading, grounded: true, pos: { x: -116, y: 188, z: 15 }, verticalSpeed: 0 },
      1 / 30
    );
    sync();
    scene.incrementRenderId();
    skeleton.prepare();
    const transforms = skeleton.getTransformMatrices(mesh);
    assert.ok(transforms.every(Number.isFinite));
    return transforms.slice();
  };
  const rest = pose(0, 0);
  const contact = scene.getMeshByName('foot-contact');
  contact.computeWorldMatrix(true);
  assert.notEqual(contact.scaling.x, contact.scaling.z);
  assert.equal(contact.material.unlit, true);
  assert.equal(contact.nonUniformScaling, false);
  for (const bone of skeleton.bones) assert.equal(bone.getTransformNode().name, bone.name);
  for (let frame = 0; frame < 30; frame++) pose(5, frame * 0.02);
  const sprint = pose(5, 0.62);
  assert.notDeepEqual(rest.slice(64, 96), sprint.slice(64, 96));
  avatar.mesh.visible = false;
  sync();
  assert.equal(mesh.isEnabled(), false);
});
test('Nearby idle pedestrians keep their identity and leave the pool across the outer threshold', (t) => {
  const scene = world(t);
  const select = nearWalkers(scene, {
    commuter: decodeSkin(model('commuter')),
    resident: decodeSkin(model('resident')),
  });
  const torso = new Float32Array(32),
    feet = new Float32Array(64);
  for (let i = 0; i < 2; i++) {
    torso[i * 16] = 1;
    feet[i * 32 + 13] = feet[i * 32 + 29] = 15.073;
  }
  const people = {
    torso: { instanceMatrix: { array: torso } },
    feet: { instanceMatrix: { array: feet } },
    people: [{ scale: 1 }, { scale: 1 }],
  };
  function run(d, level = 2) {
    const replaced = new Set();
    const count = select(
      [
        { id: 1, i: 0, d: d * d },
        { id: 0, i: 1, d: d * d },
      ],
      people,
      1,
      level,
      replaced
    );
    assert.equal(replaced.size, count);
    return count;
  }
  assert.equal(run(13), 0);
  assert.equal(run(9), 2);
  assert.equal(run(13), 2);
  for (const m of scene.meshes) assert.ok(Math.abs(m.position.y) < 0.00001);
  assert.equal(run(15), 0);
  assert.equal(run(2, 0), 0);
});
test('Parapets preserve the slope of nearly flat roofs and skip gables and short returns', () => {
  const a = [1, 2, 5];
  const points = [];
  function face(kind, tint, ...corners) {
    assert.equal(kind, 'trim');
    const [v, w, x] = corners.map((p) => Vector3.FromArray(p));
    assert.ok(Vector3.Cross(w.subtract(v), x.subtract(v)).length() > 1e-6);
    points.push(...corners);
  }
  assert.equal(parapet(face, a, [1, 3, 5]), false);
  assert.equal(parapet(face, a, [1, 9, 6]), false);
  assert.equal(points.length, 0);
  assert.ok(parapet(face, a, [1, 9, 5.05]));
  for (const [x, y, z] of points) {
    assert.ok(x > 0.95 && x < 1.18 && y > 2 && y < 9);
    const offset = z - (5 + (0.05 * (y - 2)) / 7);
    assert.ok(offset >= -0.033 && offset < 0.212);
  }
});

test('Skinned soles stay on the ground through a walk and leave it in flight', (t) => {
  const scene = world(t);
  const avatar = createAvatar();
  const skin = decodeSkin(model('runner'));
  const sync = syncAvatar(scene, avatar.mesh, null, skin);
  const mesh = scene.getMeshByName('Buceo runner');
  const soles = [];
  const { positions, matricesIndices } = skin.data;
  for (let k = 0; k < positions.length; k += 3) {
    if (positions[k + 1] < -0.01)
      soles.push([...positions.slice(k, k + 3), matricesIndices[(k / 3) * 4] * 16]);
  }
  assert.ok(soles.length >= 16);
  for (const speed of [0, 1.6, 5.4, 0]) {
    let peak = -Infinity;
    for (let frame = 0; frame < 60; frame++) {
      avatar.update(
        { speed, grounded: true, pos: { x: -116, y: 188, z: 15 }, heading: 0, verticalSpeed: 0 },
        1 / 60
      );
      sync();
      scene.incrementRenderId();
      mesh.skeleton.prepare();
      const m = mesh.skeleton.getTransformMatrices(mesh);
      const low = Math.min(
        ...soles.map(([x, y, z, j]) => x * m[j + 1] + y * m[j + 5] + z * m[j + 9] + m[j + 13])
      );
      assert.ok(low > -0.002);
      peak = Math.max(peak, low);
    }
    if (speed > 5) assert.ok(peak > 0.025 && peak < 0.1);
    else assert.ok(peak < 0.002);
  }
});

test('Two walkers with the same outfit preference retain separate rigs when packed in reverse order', (t) => {
  const scene = world(t);
  const select = nearWalkers(scene, {
    commuter: decodeSkin(model('commuter')),
    resident: decodeSkin(model('resident')),
  });
  const torso = new Float32Array(32),
    feet = new Float32Array(64);
  const people = {
    torso: { instanceMatrix: { array: torso } },
    feet: { instanceMatrix: { array: feet } },
    people: Array.from({ length: 15 }, () => ({ scale: 1 })),
  };
  function run(first, second) {
    const replaced = new Set();
    torso[0] = torso[16] = 1;
    torso[12] = first;
    torso[28] = second;
    const candidates = [
      { id: first, i: 0, d: 49 },
      { id: second, i: 1, d: 52 },
    ];
    assert.equal(select(candidates, people, 0, 2, replaced), 2);
    assert.deepEqual([...replaced].sort(), [0, 1]);
    return scene.meshes.map((m) => m.position.x);
  }
  assert.deepEqual(run(0, 2), run(2, 0));
  assert.deepEqual(run(14, 0), run(0, 14));
});

test('The outfit atlas covers each rig and retains the GE pigments after a slot is recycled', (t) => {
  const scene = world(t);
  const wardrobe = {};
  for (const key of ['runner', 'resident', 'commuter']) {
    const m = decodeSkin(model(key));
    assert.equal(m.data.uvs.length * 3, m.data.positions.length * 2);
    assert.ok(m.data.uvs.every((c) => c >= 0 && c <= 1));
    assert.ok(m.data.indices.length / 3 < (key === 'runner' ? 29000 : 23500));
    if (key !== 'runner') {
      assert.deepEqual([...new Set(m.panels.map((p) => p[1]))].sort(), [-1, 0, 1, 2, 3, 4]);
      wardrobe[key] = m;
    }
  }
  const select = nearWalkers(scene, wardrobe);
  const instanceMatrix = { array: new Float32Array(32) };
  instanceMatrix.array[0] = 1;
  const color = (r, g, b) => ({ array: new Float32Array([r, g, b]) });
  const people = {
    people: [{ scale: 1 }, { scale: 1 }, { scale: 1 }],
    torso: {
      instanceMatrix,
      instanceColor: color(0.6, 0.1, 0.12),
      geometry: { attributes: { skinTint: color(0.44, 0.34, 0.23), hairTint: color(0.08, 0.05, 0.03) } },
    },
    feet: { instanceMatrix, instanceColor: color(0.2, 0.1, 0.3) },
    legs: { instanceColor: color(0.1, 0.3, 0.2) },
  };
  const mesh = scene.getMeshByName('Buceo commuter');
  const source = wardrobe.commuter.data.colors.slice();
  const coat = wardrobe.commuter.panels.find((p) => p[1] === 0)[0] * 4;
  const dress = (id) => {
    select([{ i: 0, id, d: 1 }], people, 2, 2, new Set());
    return mesh.getVerticesData('color').slice();
  };
  const red = dress(0);
  people.torso.instanceColor = color(0.1, 0.6, 0.12);
  const green = dress(2);
  assert.ok(red[coat] > green[coat] * 4);
  assert.ok(green[coat + 1] > red[coat + 1] * 4);
  assert.deepEqual(source, wardrobe.commuter.data.colors);
  assert.ok(green.every((v) => Number.isFinite(v) && v >= 0 && v <= 1));
});

test('Blinking moves the lids without changing the bind shape or the number of draws', (t) => {
  const scene = world(t);
  const avatar = createAvatar();
  avatar.mesh.visible = true;
  const skin = decodeSkin(model('runner'));
  const initial = skin.data.positions.slice();
  const sync = syncAvatar(scene, avatar.mesh, null, skin);
  const mesh = scene.getMeshByName('Buceo runner');
  const blink = mesh.morphTargetManager.getTarget(0);
  sync(0.46);
  assert.ok(blink.influence > 0.99);
  assert.notDeepEqual(blink.getPositions(), initial);
  sync(0.14);
  assert.equal(blink.influence, 0);
  assert.deepEqual(initial, skin.data.positions);
  assert.equal(scene.meshes.length, 2);
});

test('Garment seams never interpolate across the opposite garment or a face chart', () => {
  for (const key of ['runner', 'resident', 'commuter']) {
    const { uvs, indices } = decodeSkin(model(key)).data;
    const charts = [];
    for (let i = 0; i < uvs.length; i += 2) {
      const x = uvs[i] * 2048;
      const y = uvs[i + 1] * 2048;
      charts.push(y < 560 ? 'head' : Math.floor(x / 512) + 4 * Number(y >= 1296));
    }
    for (let i = 0; i < indices.length; i += 3) {
      const island = charts[indices[i]];
      assert.equal(charts[indices[i + 1]], island);
      assert.equal(charts[indices[i + 2]], island);
    }
    assert.equal(new Set(charts).size, 3);
  }
});

test('The resident coat bends with both thighs while the hidden trouser ends stay tucked', () => {
  const { panels, data } = decodeSkin(model('resident'));
  const { positions, matricesIndices, matricesWeights } = data;
  const sides = new Set();
  for (const [k, [start, part]] of panels.entries()) {
    if (part !== 0 && part !== 1) continue;
    const end = panels[k + 1]?.[0] ?? positions.length / 3;
    for (let i = start; i < end; i++) {
      const y = positions[3 * i + 1];
      const z = positions[3 * i + 2];
      if (part === 0 && y < 0.83) {
        assert.deepEqual([matricesIndices[i * 4], matricesIndices[i * 4 + 1]], [4, 9]);
        if (Math.abs(z) > 0.09) {
          assert.equal(matricesWeights[4 * i + Number(z > 0)], 1);
          sides.add(Math.sign(z));
        }
      }
      if (part === 1 && y > 0.81) {
        // Only the hip insert can extend this far above the hem.
        assert.equal(matricesIndices[i * 4], 0);
      }
    }
  }
  assert.equal(sides.size, 2);
});
