import { build } from 'esbuild';
await build({
  nodePaths: [process.cwd() + '/node_modules'],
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

const { stageActors } = await import('./s21-assets.mjs');
await stageActors('public');

// The stable game and v3 continue using the original export.
const { publish } = await import('./sectors.mjs');
await publish();
