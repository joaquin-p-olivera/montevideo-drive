import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';

// Keep the same HUD, controls, world and renderer. The normal entry point
// compiles with the experiment removed, including its dynamic import.
const html = await readFile('public/index.html', 'utf8');
if (!html.includes('./app.js?v=dev')) throw Error('Missing game entry');
await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  target: 'es2020',
  format: 'iife',
  define: { 'import.meta.url': 'location.href', __SCENE_LAB__: 'true' },
  outfile: 'public/escena.js',
});
await writeFile(
  'public/escena.html',
  html.replace('./app.js?v=dev', './escena.js?v=dev').replace('<title>', '<title>Laboratorio Rivera · ')
);
await build({
  entryPoints: ['src/scene-lab/gpu/main.js'],
  bundle: true,
  minify: true,
  target: 'es2022',
  format: 'esm',
  outfile: 'public/rivera-gpu.js',
});
