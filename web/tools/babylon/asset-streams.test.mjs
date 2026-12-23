import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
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
    // Read the serialized offsets directly, independently of the runtime reader.
    const raw = new DataView(bytes),
      size = raw.getUint32(12, true);
    const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, size)));
    const names = {
      POSITION: 'position',
      NORMAL: 'normal',
      TEXCOORD_0: 'uv',
      COLOR_0: 'color',
      _DOORJOINTS: '_doorjoints',
    };
    function verify(channel, id) {
      const a = doc.accessors[id],
        v = doc.bufferViews[a.bufferView],
        offset = size + 28 + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
      const [read, width] = {
        5121: ['getUint8', 1],
        5123: ['getUint16', 2],
        5125: ['getUint32', 4],
        5126: ['getFloat32', 4],
      }[a.componentType];
      assert.equal(channel.count, a.count);
      assert.equal(channel.itemSize, { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type]);
      const scale = a.normalized ? 1 / (2 ** (width * 8) - 1) : 1;
      for (let i = 0; i < a.count; i++)
        for (let k = 0; k < channel.itemSize; k++) {
          const value =
            raw[read](offset + i * (v.byteStride ?? width * channel.itemSize) + k * width, true) * scale;
          assert.ok(Math.abs(channel.getComponent(i, k) - value) < 1e-6);
        }
    }
    let cursor = 0;
    for (const node of doc.nodes)
      if (node.mesh !== undefined)
        for (const primitive of doc.meshes[node.mesh].primitives) {
          const part = parts[cursor++];
          assert.equal(part.name, node.name);
          verify(part.geometry.index, primitive.indices);
          for (const [semantic, id] of Object.entries(primitive.attributes))
            verify(part.geometry.attributes[names[semantic]], id);
        }
    assert.equal(cursor, parts.length);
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
