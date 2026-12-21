// Snapshot the geometry-checked additions produced by Data Engineering (#127).
// From the repository root, after reviewing the audit:
// python pipeline/road_directions_patch.py --out data/network-review.json
// node web/tools/navigation-directions.mjs data/network-review.json
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const { network } = JSON.parse(readFileSync(new URL('../public/assets/props.json', import.meta.url)));
const reviewed = JSON.parse(readFileSync(process.argv[2]));
assert.equal(reviewed.length, network.length);
const additions = {};
for (const [i, original] of network.entries()) {
  const row = reviewed[i];
  assert.deepEqual(row.pts, original.pts);
  assert.equal(row.name, original.name);
  if (row.direction === original.direction) continue;
  assert.equal(original.direction ?? 'unknown', 'unknown');
  assert.ok(['forward', 'reverse', 'both'].includes(row.direction));
  assert.ok(row.osmWays.length && row.osmWays.every(Number.isSafeInteger));
  const { name, direction, osmWays } = row;
  additions[i] = { name, direction, osmWays, pts: row.pts.map(([x, y]) => [x, y]) };
}
const rows = Object.entries(additions).map(([i, row]) => '  "' + i + '": ' + JSON.stringify(row));
writeFileSync(
  new URL('../src/navigation-directions.json', import.meta.url),
  '{\n' + rows.join(',\n') + '\n}\n'
);
console.log('Reviewed navigation additions:', rows.length);
