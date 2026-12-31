import test from 'node:test';
import assert from 'node:assert/strict';
import { initKitDevice } from '../../src/babylon/kit-device.js';

const time = 'timestamp-query';
const astc = 'texture-compression-astc';
const etc = 'texture-compression-etc2';
const bc = 'texture-compression-bc';

function adapter(features, failures = 0) {
  const descriptor = {};
  const requests = [];
  const engine = {
    async initAsync() {
      if (!features) throw Error('adapter');
      this.supportedExtensions = features;
      // Babylon 9.40 filters in place before requesting a device.
      descriptor.requiredFeatures = descriptor.requiredFeatures.filter((f) => features.includes(f));
      requests.push(descriptor.requiredFeatures);
      if (requests.length <= failures) throw Error('device');
      this.enabledExtensions = [...descriptor.requiredFeatures];
      if (failures === -1) throw Error('canvas');
    },
  };
  return { requests, run: () => initKitDevice(engine, descriptor) };
}

test('Solano requests only supported ETC1S and UASTC targets, independently of timing', async () => {
  for (const features of [[], [bc], [time], [astc], [etc], [time, astc, etc, bc], [astc, etc]]) {
    const { run, requests } = adapter(features);
    await run();
    assert.deepEqual(requests, [features.filter((f) => f !== bc)]);
  }
});

test('Device acquisition can fall back to original timing and then no optional features', async () => {
  for (const [features, expected] of [
    [
      [time, astc, etc],
      [[time, astc, etc], [time], []],
    ],
    [
      [etc, astc],
      [[astc, etc], []],
    ],
    [[time], [[time], []]],
  ]) {
    const { run, requests } = adapter(features, expected.length - 1);
    await run();
    assert.deepEqual(requests, expected);
  }
});

test('Do not retry absent adapters, live devices or rejected baseline devices', async () => {
  for (const [features, failures, message, count] of [
    [null, 0, /adapter/, 0],
    [[time, astc], -1, /canvas/, 1],
    [[time, astc], 3, /device/, 3],
    [[], 1, /device/, 1],
  ]) {
    const { run, requests } = adapter(features, failures);
    await assert.rejects(run, message);
    assert.equal(requests.length, count);
  }
});
