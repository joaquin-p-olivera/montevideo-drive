import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tileBounds, worldGrid } from '../src/world/grid.mjs';
import corridor from '../public/corredor/world.json' with { type: 'json' };
import { audit, trace } from './s18-coverage.mjs';

test('grid crossings include intermediate cells in either direction without corner-only contacts', () => {
  const [x, y] = worldGrid.anchor;
  const a = [x - 1, y - 1],
    b = [x + 257, y + 257];
  const ids = ['x-1_y-1', 'x0_y0', 'x1_y1'];
  assert.deepEqual(
    trace([a, a, b]).map((s) => s.id),
    ids
  );
  assert.deepEqual(
    trace([b, a]).map((s) => s.id),
    ids.reverse()
  );
  assert.deepEqual(
    trace([
      [x, y - 1],
      [x, y],
      [x, y + 2],
    ]),
    [
      { id: 'x0_y-1', entryMeters: 0 },
      { id: 'x0_y0', entryMeters: 1 },
    ]
  );
});

test('Rivera and Donizetti have different index coverage, neither overlaps the shipped corridor', () => {
  const result = audit();
  assert.deepEqual(result.center, [580252.08, 6138151.6]);
  assert.equal(
    Object.values(result.pilotSquareMeters).reduce((a, b) => a + b, 0),
    90000
  );
  assert.equal(result.frontIndex.pilotPercent, 51.31);
  assert.deepEqual(result.frontIndex.missing, ['x1_y-8', 'x1_y-7']);
  assert.deepEqual(result.frontIndex.routeGaps.donizetti63to41, []);
  assert.deepEqual(
    result.routes.donizetti63to41.map((s) => s.id),
    ['x0_y-8', 'x0_y-9', 'x1_y-9']
  );
  assert.equal(result.routes.solano79[1].id, result.pivotTile);
  assert.equal(result.routes.solano79[1].entryMeters, 5.87);
  assert.equal(result.publishedCorridor.pilotPercent, 0);
  assert.deepEqual(result.publishedCorridor.missingCorridorTiles, []);
});

test('future sector at the storefront raises an overlap flag and duplicate regional owners fail validation', () => {
  const catalog = structuredClone(corridor);
  const bounds = tileBounds(1, -8);
  const added = {
    ...catalog.tiles[0],
    index: [1, -8],
    id: 'x1_y-8',
    bounds,
    origin: [...bounds.slice(0, 2), 0],
    buildingIds: ['test-building'],
    buildingDependencies: [],
    missingBuildingReferences: [],
  };
  catalog.tiles.push(added);
  const projected = audit(catalog).externalWorld;
  assert.equal(projected.checkOverlap879, true);
  assert.deepEqual(projected.missing, ['x0_y-8', 'x0_y-7', 'x1_y-7']);
  assert.deepEqual(projected.routeGaps.solano79, ['x0_y-8']);
  added.buildingIds.push(catalog.tiles.find((t) => t.buildingIds.length).buildingIds[0]);
  assert.throws(() => audit(catalog), /Duplicate building ID/);
});

test('visibility reports and published worlds remain separate and reject duplicates', () => {
  const report = { kind: 'street-visibility', revision: 'test', sectors: [{ id: 'x1_y-8' }] };
  const result = audit(report);
  assert.equal(result.streetVisibility.checkOverlap879, true);
  assert.equal(result.publishedCorridor.checkOverlap879, false);
  assert.equal(result.externalWorld, undefined);
  report.sectors.push({ id: 'x1_y-8' });
  assert.throws(() => audit(report), /Duplicate sector/);
});
