// Run after staging with node tools/babylon/s21-assets.mjs.
// For a deployed package, pass its models/s21 directory as the first argument.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { glbAccessors } from '../src/babylon/asset-streams.js';
import { CAR_TYPES, carContact } from '../src/carmodels.js';
import { gunzipSync } from 'node:zlib';

const root = process.argv[2] ?? fileURLToPath(new URL('../public/models/s21/', import.meta.url));
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
function asset(name) {
  const data = readFileSync(join(root, name));
  assert.equal(data.length, manifest.files[name], name + ' size differs from manifest');
  return data;
}
assert.ok(asset('ROCKETBOX-LICENSE.md').length);
function near(value, target, label) {
  assert.ok(Math.abs(value - target) < 0.001, label + ' expected ' + target + ' got ' + value);
}

function measure(name, vehicle, entry) {
  const file = vehicle ? asset(name) : gunzipSync(asset(name));
  const { json: g } = glbAccessors(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  let triangles = 0,
    top = -Infinity,
    bottom = Infinity;
  for (const [i, node] of g.nodes.entries()) {
    if (node.mesh == null) continue;
    assert.ok(
      g.scenes[g.scene ?? 0].nodes.includes(i) && !node.matrix && !node.rotation,
      name + ' mesh frame'
    );
    assert.deepEqual(node.scale ?? [1, 1, 1], [1, 1, 1]);
    for (const part of g.meshes[node.mesh].primitives) {
      assert.equal(part.mode ?? 4, 4);
      const pos = g.accessors[part.attributes.POSITION];
      triangles += g.accessors[part.indices].count / 3;
      const y = node.translation?.[1] ?? 0;
      top = Math.max(top, y + pos.max[1]);
      bottom = Math.min(bottom, y + pos.min[1]);
    }
  }
  if (vehicle) near(bottom, 0, name + ' ground');
  else assert.ok(Math.abs(bottom) < 0.01, name + ' sole');
  const limit = vehicle ? 25000 : 12000;
  assert.ok(Number.isInteger(triangles) && triangles > 0, name + ' triangles');
  // TA's initial per-model targets are diagnostic, not release gates.
  console.log(
    name,
    file.length,
    'bytes',
    triangles,
    'triangles',
    triangles > limit ? 'OVER' : 'within',
    limit,
    'height',
    top.toFixed(4)
  );
  if (vehicle) {
    const sedan = CAR_TYPES.sedan;
    const [a, b] = carContact(sedan).axles;
    near(top, name === 'taxi-0.glb' ? 1.628 : sedan.H, name + ' roof');
    for (const axle of ['Rear', 'Front'])
      for (const side of ['Left', 'Right']) {
        const hub = axle + side;
        const nodes = g.nodes.filter((n) => n.name === hub && n.mesh != null);
        assert.equal(nodes.length, 1, name + ' ' + hub);
        const pivot = nodes[0].translation;
        [axle === 'Front' ? a : -a, sedan.r, side === 'Right' ? b : -b].forEach((v, j) =>
          near(pivot[j], v, name + ' ' + hub)
        );
      }
  } else {
    assert.equal(g.skins[0].joints.length, 80);
    const female = entry.key.startsWith('f');
    assert.ok(Math.abs(top - entry.bind) < 0.02, name + ' height');
    for (const [level, count] of entry.triangles.entries()) {
      const total = g.meshes[0].primitives.reduce(
        (n, p) => n + g.accessors[[p.indices, ...p.extras.lod][level]].count / 3,
        0
      );
      assert.equal(total, count, name + ' LOD ' + level);
    }
    for (const [clip, frames] of Object.entries({
      walk: 36,
      wait: female ? 134 : 139,
      left: 70,
      right: female ? 70 : 65,
    })) {
      const animation = g.animations.find((a) => a.name === clip);
      assert.ok(animation?.channels.length, name + ' missing ' + clip);
      near(
        Math.max(...animation.samplers.map((s) => g.accessors[s.input].max[0])),
        frames / 30,
        name + ' ' + clip
      );
    }
  }
}
const variants = new Set();
for (const page of manifest.pages) {
  for (const image of page.images) assert.equal(asset(image).toString('ascii', 8, 12), 'WEBP');
  for (const entry of page.actors) {
    measure(entry.file, false, entry);
    variants.add(entry.key + '-' + entry.style);
  }
}
assert.equal(variants.size, 32);
for (const name of ['civil-0.glb', 'taxi-0.glb']) {
  if (manifest.vehicles) measure(name, true);
  else assert.ok(!existsSync(join(root, name)) && !(name in manifest.files), 'Unadvertised vehicle ' + name);
}
if (!manifest.vehicles) console.log('V3D absent, use the built-in sedan');
