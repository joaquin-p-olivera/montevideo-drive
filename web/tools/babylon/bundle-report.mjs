import { geometryOnly } from './geometry-only.mjs';
// Audit the production game separately from experiments and historical screenshots.
import { build } from 'esbuild';
import { gzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
const {
  metafile,
  outputFiles: [bundle],
} = await build({
  entryPoints: ['src/babylon/game.js'],
  write: false,
  bundle: true,
  plugins: [geometryOnly],
  logOverride: { 'import-is-undefined': 'error' },
  minify: true,
  target: 'es2022',
  format: 'esm',
  metafile: true,
  define: { 'import.meta.url': 'location.href' },
  logLevel: 'error',
});
const inputs = Object.values(metafile.outputs)[0].inputs;
const three = (file) => file.includes('node_modules/three/');
const modules = Object.keys(inputs);
const importers = modules
  .filter((file) => file.startsWith('src/') && metafile.inputs[file].imports.some((i) => three(i.path)))
  .sort();
const report = {
  entry: 'src/babylon/game.js',
  minifiedBytes: bundle.contents.length,
  gzipBytes: gzipSync(bundle.contents).byteLength,
  threeBytes: modules.filter(three).reduce((sum, file) => sum + inputs[file].bytesInOutput, 0),
  dependencies: modules
    .filter((file) => three(file) && inputs[file].bytesInOutput > 0)
    .map((file) => ({ file, bytes: inputs[file].bytesInOutput })),
  directImports: importers.filter((file) => file.startsWith('src/babylon/')),
  sharedImporters: importers.filter((file) => !file.startsWith('src/babylon/')),
  legacyLoaders: modules.filter(
    (file) => three(file) && file.endsWith('/GLTFLoader.js') && inputs[file].bytesInOutput > 0
  ),
};
console.log(JSON.stringify(report, null, 2));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(report, null, 2));
if (
  report.directImports.length ||
  report.legacyLoaders.length ||
  modules.includes('src/main.js') ||
  modules.some((file) => three(file) && (file.includes('/build/') || file.endsWith('/WebGLRenderer.js')))
) {
  throw Error('Unexpected legacy dependency in the Babylon entry');
}
