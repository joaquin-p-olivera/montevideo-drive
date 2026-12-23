import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetStreams } from '../../src/babylon/asset-streams.js';
import { playerModel } from '../../src/babylon/vehicle-streams.js';
const models = new URL('../../public/models/', import.meta.url);
test('native streams match every original vehicle primitive, including padded normalized paint', async () => {
  for (const file of [
    'hero-sedan.glb',
    ...readdirSync(new URL('buceo/', models))
      .filter((n) => n.endsWith('.glb'))
      .map((n) => 'buceo/' + n),
  ]) {
    const bytes = Uint8Array.from(readFileSync(new URL(file, models))).buffer;
    const { parts } = assetStreams(bytes);
    const old = await new GLTFLoader().parseAsync(bytes, '');
    for (const { name, geometry: g } of parts) {
      const ref = old.scene.getObjectByName(name).geometry;
      assert.deepEqual(g.index.array, ref.index.array);
      for (const [key, attr] of Object.entries(g.attributes)) {
        const source = ref.attributes[key];
        assert.equal(attr.count, source.count);
        for (let i = 0; i < attr.count; i++)
          for (let k = 0; k < attr.itemSize; k++)
            assert.ok(Math.abs(attr.getComponent(i, k) - source.getComponent(i, k)) < 1e-6);
      }
    }
    if (file.includes('buceo/')) {
      const model = playerModel(bytes, file.split('/')[1].split('-')[0], file.includes('player'));
      assert.ok(model.body.index.count && model.running.wheel.index.count);
    }
    assert.throws(() => assetStreams(bytes.slice(0, -1)), /Invalid GLB/);
  }
});

test('reject an out-of-bounds triangle before any mesh is uploaded', () => {
  const bytes = Uint8Array.from(readFileSync(new URL('hero-sedan.glb', models))).buffer;
  const { geometry } = assetStreams(bytes).parts[0];
  assert.ok(geometry.attributes.position.count < 65535);
  geometry.index.array[geometry.index.count - 1] = 65535;
  assert.throws(() => assetStreams(bytes), /Invalid triangle stream/);
});
