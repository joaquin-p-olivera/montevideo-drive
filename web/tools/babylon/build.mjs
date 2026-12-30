import { gzipSync } from 'node:zlib';
import { walkModels } from '../../src/rivera-lab/walk-kit.js';
import { publishKits } from './solano-ktx2.mjs';
import { blockAssets } from '../../src/rivera-lab/block-assets.js';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { publishCast } from './diversity-assets.mjs';
import { build } from 'esbuild';
await build({
  entryPoints: [
    'src/babylon/main.js',
    'src/babylon/v3.js',
    'src/babylon/game.js',
    'src/babylon/civilian-game.js',
  ],
  outdir: 'public/babylon',
  entryNames: '[name]',
  chunkNames: 'chunks/[name]-[hash]',
  format: 'esm',
  target: 'es2022',
  splitting: false,
  bundle: true,
  logOverride: { 'import-is-undefined': 'error' },
  minify: true,
  define: { 'import.meta.url': 'location.href' },
});

// The stable game and v3 continue using the original export.
const { publish } = await import('./sectors.mjs');
await publish();
await publishCast('public/babylon/diversity');

// Publish the approved, versioned TA kit without the offline viewer or generators.
const shop = 'public/models/buceo/solano';
await mkdir(shop, { recursive: true });
const modelsToPack = [];

// Derive the texture list from the shipped models, including any PBR maps
// shared across the three tiers. Fail here instead of shipping a broken kit.
for (const [family, models] of Object.entries({ ...blockAssets, '': ['coffee', 'books', 'open-coffee'] })) {
  const files = new Set();
  for (const model of models) {
    for (const level of [0, 1, 2]) {
      const name = model + '-' + level + '.glb';
      const data = await readFile('../art/technical/rivera/' + family + '/' + name);
      const json = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)));
      files.add(name);
      modelsToPack.push(family ? family + '/' + name : name);
      for (const { uri } of json.images) {
        if (!/^[\w-]+\.png$/.test(uri)) throw Error('Unexpected texture path in ' + name);
        files.add(uri);
      }
    }
  }
  await mkdir(shop + '/' + family, { recursive: true });
  for (const file of files)
    await copyFile('../art/technical/rivera/' + family + '/' + file, shop + '/' + family + '/' + file);
}

await publishKits(modelsToPack, '../art/technical/rivera', 'public/babylon/solano-ktx2');

// Publish only the four selected source meshes. Play decodes geometry
// streams directly and shares a single cropped atlas between both sites.
await mkdir('public/babylon/walk-kit', { recursive: true });
for (const [key, path] of Object.entries(walkModels)) {
  const source = await readFile('../art/technical/rivera/' + path + '.glb');
  await writeFile('public/babylon/walk-kit/' + key + '.glb.gz', gzipSync(source, { level: 9 }));
}
