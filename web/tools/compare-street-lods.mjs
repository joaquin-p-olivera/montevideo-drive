// Compare two extracted regional-street-facades artifacts through the game decoder.
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { streetIndex, streetTile } from '../src/corridor/reviewed.mjs';

const [, , previous, current] = process.argv;
assert(previous && current, 'Pass the baseline and candidate artifact directories');
const json = async (url) => JSON.parse(await readFile(url, 'utf8'));
globalThis.fetch = async (url, { signal }) => new Response(await readFile(url, { signal }));

async function open(root) {
  const url = pathToFileURL(resolve(root, 'world.json'));
  const catalog = await json(url);
  const pin = await json(new URL('streets/pin.json', url));
  const descriptors = await streetIndex(url, pin, catalog, false);
  const index = await json(new URL('streets/index.json', url));
  const stats = {
    packets: descriptors.size,
    buildings: 0,
    walls: 0,
    triangles: 0,
    bytes: 0,
    gzipBytes: 0,
    peakBytes: 0,
  };
  const seen = new Set();
  async function read(tile) {
    const asset = descriptors.get(tile.id);
    const walls = new Map();
    if (!asset) return walls;
    const entries = await streetTile(url, { tile, asset }, new AbortController().signal);
    stats.buildings += entries.size;
    stats.bytes += asset.bytes;
    stats.peakBytes = Math.max(stats.peakBytes, asset.bytes);
    stats.gzipBytes += (await stat(new URL('streets/' + asset.sha256 + '.json.gz', url))).size;
    for (const [owner, entry] of entries) {
      for (const part of entry.parts) {
        if (!walls.has(part.wall)) {
          assert(!seen.has(part.wall), part.wall);
          seen.add(part.wall);
          walls.set(part.wall, { owner, parts: [] });
        }
        walls.get(part.wall).parts.push(part);
        stats.triangles += part.position.length / 6;
      }
    }
    stats.walls += walls.size;
    return walls;
  }
  return { catalog, index, stats, read };
}

const before = await open(previous);
const after = await open(current);
assert([1, 2].includes(before.index.schemaVersion));
assert.equal(after.index.schemaVersion, 2);
assert.equal(before.index.integration, after.index.integration);
assert.deepEqual(before.catalog, after.catalog);
let retained = 0;
let recovered = 0;
for (const tile of before.catalog.tiles) {
  const baseline = await before.read(tile);
  const candidate = await after.read(tile);
  for (const [key, wall] of baseline) {
    // Includes ownership, part order, materials, every float32 and RGBA byte.
    assert.deepEqual(candidate.get(key), wall, tile.id + '/' + key);
    retained++;
  }
  for (const [key, wall] of candidate) {
    if (baseline.has(key)) continue;
    assert(
      wall.parts.every((part) => part.lod === 'far'),
      key
    );
    recovered++;
  }
}
console.log(
  JSON.stringify(
    { sectors: before.catalog.tiles.length, retained, recovered, before: before.stats, after: after.stats },
    null,
    2
  )
);
