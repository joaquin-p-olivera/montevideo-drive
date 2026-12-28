import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPanels } from '../../src/babylon/mapped-fronts.js';
import { installDisplay } from '../../src/babylon/facade-atlas.js';

test('an early optional panel failure still permits the municipal wall fallback', async (t) => {
  const log = t.mock.method(console, 'warn', () => {});
  let request;
  const panels = loadPanels(async (...args) => {
    request = args;
    throw Error('offline');
  });
  assert.deepEqual(request, ['./assets/panels.bin', true]);
  assert.equal(await panels, null);
  assert.equal(log.mock.callCount(), 1);
});

test('the early storefront image decodes only for a matching atlas and can fall back to shelf art', async () => {
  let calls = 0;
  const image = {
    async decode() {
      calls++;
      throw Error('missing');
    },
  };
  await installDisplay([], false, false, image);
  assert.equal(calls, 0);
  await installDisplay([{ kind: 'shop-recess', map: {} }], false, false, image);
  assert.equal(calls, 1);
});
