import { publishCast } from './diversity-assets.mjs';
import { copyFile, mkdir } from 'node:fs/promises';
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
for (const file of [
  'paint.png',
  'surface.png',
  ...['coffee', 'books'].flatMap((name) => [0, 1, 2].map((lod) => name + '-' + lod + '.glb')),
])
  await copyFile('../art/technical/rivera/' + file, shop + '/' + file);
