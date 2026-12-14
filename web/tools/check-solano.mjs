import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { loadCity } from '../src/data.js';
import { solanoDetails } from '../src/solano.js';

globalThis.fetch = async path => new Response(await readFile(new URL(path, import.meta.url)));
globalThis.document = { createElement: () => ({getContext: () => ({fillRect(){},fillText(){}})}) };
const city = await loadCity('../public/assets');
const [sign, parts, glass] = solanoDetails(city);
assert.ok(sign.material.map.isCanvasTexture);
assert.deepEqual(parts.userData.solanoAnchors.sort((a, b) => a - b), [
  868, 869, 870, 872, 873, 874, 875, 876, 879, 977, 977, 977, 978, 978, 980, 980, 981, 982, 983,
]);
assert.ok(glass.count > 0 && parts.count + glass.count < 1000);
assert.ok(glass.instanceMatrix.array.every(Number.isFinite));
assert.ok(parts.instanceMatrix.array.every(Number.isFinite));
city.arrays.wall_bld.fill(0);
assert.deepEqual(solanoDetails(city), []);
