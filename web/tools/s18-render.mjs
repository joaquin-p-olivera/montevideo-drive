// Read snapshots from architecture_review.py, not RAF reports from the M2.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const [dir, ...names] = process.argv.slice(2);
if (!dir) throw Error('Usage: node tools/s18-render.mjs <stills-directory> [drive tower shops ...]');
const views = ['drive', 'tower', 'terraces', 'mural', 'shops', 'grido', 'night', 'rain'];
const mib = (bytes) => +(bytes / 1048576).toFixed(2);

// On-disk source JPEGs and estimated RGBA8 storage with mipmaps are different quantities.
function asphalt(size, folder) {
  const paths = ['diff', 'nor_gl'].map(
    (kind) =>
      new URL(
        '../public/textures/' + folder + '/asphalt_02_' + kind + '_' + size / 1024 + 'k.jpg',
        import.meta.url
      )
  );
  return {
    size,
    jpegBytes: paths.reduce((bytes, url) => bytes + statSync(url).size, 0),
    rgbaMipMiBEstimate: mib((paths.length * size * size * 4 * 4) / 3),
  };
}

const snapshots = (names.length ? names : views).map((name) => {
  assert.ok(views.includes(name), 'Unknown view: ' + name);
  const { tick, hour, weather, state: s } = JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8'));
  assert.deepEqual(
    [
      tick,
      hour,
      weather,
      s.districtReady,
      s.width,
      s.height,
      s.webgpu,
      s.level,
      s.showcase,
      s.riveraQuality.temporal,
      s.cars,
      s.people,
      s.network.errors,
      s.network.pending,
    ],
    [
      108,
      name === 'night' ? 21.5 : 16,
      name === 'rain' ? 'rain' : 'clear',
      true,
      1920,
      1080,
      true,
      2,
      true,
      true,
      100,
      200,
      0,
      0,
    ],
    'Unexpected workload or incomplete sector data: ' + name
  );
  for (const v of [
    s.network.loaded,
    s.activeTiles,
    s.riveraQuality.asphaltSize,
    s.indices,
    s.triangles,
    s.residentTriangles,
    s.residentBytes,
    s.textures,
    s.architecture.texturePixels,
  ]) {
    assert.ok(Number.isSafeInteger(v) && v > 0, 'Missing counter: ' + name);
  }
  return {
    name,
    hour,
    weather,
    activeIndices: s.indices,
    triangleEquivalents: s.indices / 3,
    staticTriangles: s.triangles,
    residentTriangles: s.residentTriangles,
    residentGeometryMiB: mib(s.residentBytes),
    loadedSectors: s.network.loaded,
    enabledTiles: s.activeTiles,
    shadowRejectedIndices: s.shadowPasses.map((p) => p.skippedIndices),
    sceneTextures: s.textures,
    asphaltWidth: s.riveraQuality.asphaltSize,
    frontageTriangles: s.architecture.triangles,
    frontageRgbaMipMiBEstimate: mib((s.architecture.texturePixels * 4 * 4) / 3),
    reusedFinishes: s.architecture.reusedFinishes,
  };
});
console.log(JSON.stringify({ asphalt: [asphalt(4096, 'peak'), asphalt(2048, 'film')], snapshots }, null, 2));
