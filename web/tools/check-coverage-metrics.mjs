import assert from 'node:assert/strict';
import { coverageMetrics } from './coverage-metrics.mjs';

const buildings = [],
  roads = [];
const counts = () => coverageMetrics(buildings, roads).map((row) => row.slice(1));
assert.deepEqual(counts(), Array(5).fill([0, 0]));
buildings.push({ source: 'Solano' }, {});
roads.push({ name: 'Verdi', direction: 'both', speedSource: 'segment' });
assert.deepEqual(counts(), [
  [1, 2],
  [0, 1],
  [0, 1],
  [0, 1],
  [0, 1],
]);
buildings.push({});
roads.push(
  { name: ' VERDI ', direction: 'unknown', speedSource: 'street' },
  { name: 'Rivera', direction: 'both', speedSource: 'street' },
  {},
  {}
);
assert.deepEqual(counts(), [
  [2, 3],
  [2, 5],
  [3, 5],
  [2, 5],
  [1, 2],
]);
console.log('Coverage totals OK · expansion, duplicate names and unnamed segments');
buildings.push({ panel: { footprint: 8 } });
assert.deepEqual(counts()[0], [2, 4]);
