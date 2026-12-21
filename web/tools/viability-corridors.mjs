// Evaluate one reproducible turn per eligible pivot, independent of file order.
import { readFileSync } from 'node:fs';
import { tileId } from '../src/world/grid.mjs';
import { validateCatalog } from '../src/world/streaming.mjs';
import { drive } from './viability-stream.mjs';

const file = process.env.REGIONAL_CATALOG;
if (!file) throw Error('Set REGIONAL_CATALOG to the regional world.json file.');
const catalog = JSON.parse(readFileSync(file, 'utf8'));
const tiles = validateCatalog(catalog);
const pivots = catalog.tiles.filter(
  ({ index: [x, y] }) =>
    (tiles.has(tileId(x - 1, y)) || tiles.has(tileId(x + 1, y))) &&
    (tiles.has(tileId(x, y + 1)) || tiles.has(tileId(x, y - 1)))
);
if (!pivots.length) throw Error('No adjacent sectors forming a turn');
console.log({ revision: catalog.revision, sectors: tiles.size, pivots: pivots.length });
for (const [lookAheadSeconds, KiBps] of [
  [0, 1024],
  [3, 1024],
  [5, 1024],
  [3, 640],
]) {
  let ready = 0,
    total = 0,
    complete = 0,
    peakBytes = 0,
    worstTicks = 0,
    skipped = 0;
  let referencesMissing = 0;
  for (const pivot of pivots) {
    // drive picks the first possible pivot, preferring west and north.
    const tiles = [pivot, ...catalog.tiles.filter((t) => t !== pivot)];
    const run = await drive({ ...catalog, tiles }, { lookAheadSeconds, KiBps });
    ready += run.readyCrossings;
    total += run.crossings;
    if (!run.incompleteTicks) complete++;
    if (run.skippedTicks) skipped++;
    if (run.missingBuildingReferences) referencesMissing++;
    worstTicks = Math.max(worstTicks, run.maxGapTicks);
    peakBytes = Math.max(peakBytes, run.peakReservedBytes);
  }
  console.log({
    lookAheadSeconds,
    KiBps,
    ready,
    total,
    complete,
    skipped,
    referencesMissing,
    worstTicks,
    peakBytes,
  });
}
