// Inspect the exact game entry without mixing the laboratory and WebGL fallback into the result.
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
const report = {
  entry: 'src/babylon/game.js',
  minifiedBytes: bundle.contents.length,
  gzipBytes: gzipSync(bundle.contents).byteLength,
  threeBytes: modules.filter(three).reduce((sum, file) => sum + inputs[file].bytesInOutput, 0),
  directImports: modules.filter(
    (file) => file.startsWith('src/babylon/') && metafile.inputs[file].imports.some((i) => three(i.path))
  ),
  legacyLoaders: modules.filter(
    (file) => three(file) && file.endsWith('/GLTFLoader.js') && inputs[file].bytesInOutput > 0
  ),
};
console.log(JSON.stringify(report, null, 2));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(report, null, 2));
