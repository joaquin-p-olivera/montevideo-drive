// Offline footprint comparison. An indexed cell is NOT a loaded mesh.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { tileAt, tileBounds, tileId, worldGrid } from '../src/world/grid.mjs';
import { validateCatalog } from '../src/world/streaming.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const round = (n) => Math.round(n * 100) / 100;
const sector = (p) => tileId(...tileAt(...p));
// Center of pipeline/config.py BBOX. Legacy props are east, north, height.
const project = ([x, y]) => [580350 + x, 6137950 + y];

// Split each leg at grid lines. Testing only mesh vertices misses intermediate
// sectors even when both endpoints have coverage.
export function trace(points) {
  const spans = [];
  let distance = 0;
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1];
    const dx = points[i][0] - x,
      dy = points[i][1] - y;
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    const t = [0, 1];
    for (const [start, delta, anchor] of [
      [x, dx, worldGrid.anchor[0]],
      [y, dy, worldGrid.anchor[1]],
    ]) {
      const size = worldGrid.tileSizeMeters;
      const a = (start - anchor) / size,
        b = (start + delta - anchor) / size;
      for (let k = Math.floor(Math.min(a, b)) + 1; k < Math.max(a, b); k++)
        t.push((k * size + anchor - start) / delta);
    }
    t.sort((a, b) => a - b);
    for (let j = 1; j < t.length; j++) {
      if (t[j] === t[j - 1]) continue;
      const mid = (t[j - 1] + t[j]) / 2;
      const id = sector([x + mid * dx, y + mid * dy]);
      if (spans.at(-1)?.id !== id) spans.push({ id, entryMeters: round(distance + t[j - 1] * length) });
    }
    distance += length;
  }
  return spans;
}

function pilotCells([x, y]) {
  const [west, south] = tileAt(x - 150, y - 150);
  const [east, north] = tileAt(x + 150, y + 150);
  const areas = {};
  for (let i = west; i <= east; i++) {
    for (let j = south; j <= north; j++) {
      const [w, s, e, n] = tileBounds(i, j);
      const area =
        (Math.min(e, x + 150) - Math.max(w, x - 150)) * (Math.min(n, y + 150) - Math.max(s, y - 150));
      if (area > 0) areas[tileId(i, j)] = round(area);
    }
  }
  return areas;
}

export function audit(extraCatalog) {
  const { network } = read('../public/assets/props.json');
  const roads = (i) => network[i].pts.map(project);
  const center = roads(79)[0];
  for (const endpoint of [roads(81)[0], roads(83).at(-1), roads(85)[0]])
    assert.deepEqual(endpoint, center, 'Recheck the Rivera junction IDs');
  assert.deepEqual(roads(63).at(-1), roads(41)[0], 'Donizetti control route disconnected');
  const pilot = pilotCells(center);
  // Proposed TA anchor from M-145. This is a design coordinate, not a survey.
  const pivot = project([-74.879, 191.038]);
  const pivotTile = sector(pivot);
  const routes = {
    solano79: trace(roads(79)),
    rivera83: trace(roads(83).reverse()),
    donizetti63to41: trace([...roads(63), ...roads(41).slice(1)]),
  };
  function compare(ids) {
    const missing = Object.keys(pilot).filter((id) => !ids.has(id));
    const missingArea = missing.reduce((sum, id) => sum + pilot[id], 0);
    return {
      tiles: ids.size,
      pilotPercent: round((90000 - missingArea) / 900),
      missing,
      checkOverlap879: ids.has(pivotTile),
      routeGaps: Object.fromEntries(
        Object.entries(routes).map(([key, spans]) => [
          key,
          spans.filter((span) => !ids.has(span.id)).map((span) => span.id),
        ])
      ),
    };
  }
  function byId(rows) {
    const ids = new Set();
    for (const { id } of rows) {
      assert.match(id, /^x-?\d+_y-?\d+$/);
      assert(!ids.has(id), 'Duplicate sector ' + id);
      ids.add(id);
    }
    return compare(ids);
  }
  const index = read('../../pipeline/reference/territory/front-index.json');
  assert.equal(index.crs, worldGrid.crs);
  const corridor = read('../public/corredor/world.json');
  const path = read('../public/corredor/route.json');
  const traversed = trace(path.points).map((span) => span.id);
  assert.deepEqual(traversed, path.tiles, 'Corridor itinerary changed');
  function catalog(world) {
    const tiles = validateCatalog(world); // Also rejects duplicate building owners.
    return {
      revision: world.revision,
      ...compare(tiles),
      missingCorridorTiles: traversed.filter((id) => !tiles.has(id)),
    };
  }
  const external = {};
  if (extraCatalog?.kind === 'street-visibility') {
    external.streetVisibility = {
      revision: extraCatalog.revision,
      integration: extraCatalog.integration,
      ...byId(extraCatalog.sectors),
    };
  } else if (extraCatalog !== undefined) {
    external.externalWorld = catalog(extraCatalog);
  }
  return {
    crs: worldGrid.crs,
    center,
    pilotSquareMeters: pilot,
    pivot,
    pivotTile,
    routes,
    frontIndex: { revision: index.revision, ...byId(index.tiles) },
    publishedCorridor: catalog(corridor),
    ...external,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length > 1) throw new Error('Usage: node tools/s18-coverage.mjs [world.json | report.json]');
  const result = audit(args.length ? JSON.parse(readFileSync(args[0], 'utf8')) : undefined);
  console.log(JSON.stringify(result, null, 2));
}
