// Run after build:babylon. Each standalone entry is an alternative, not an additive transfer.
import { build } from 'esbuild';
import { gzipSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const options = {
  entryPoints: ['main', 'v3', 'game', 'civilian-game'].map((name) => 'src/babylon/' + name + '.js'),
  outdir: 'public/babylon',
  write: false,
  bundle: true,
  logOverride: { 'import-is-undefined': 'error' },
  target: 'es2022',
  format: 'esm',
  metafile: true,
  define: { 'import.meta.url': 'location.href' },
  logLevel: 'error',
};
const { metafile: raw } = await build(options);
const { metafile, outputFiles } = await build({ ...options, minify: true });

// CDN imports can survive bundling with no input bytes. Inspect the path only,
// and never include the external URL (possibly signed) in the report.
function externalThree({ external, kind, path }) {
  if (
    !external ||
    (kind !== 'import-statement' && kind !== 'dynamic-import') ||
    !/^(?:https?:)?\/\//i.test(path)
  )
    return false;
  const pathname = URL.parse(path, 'https://example.invalid')?.pathname;
  if (!pathname || /\/@[^/]+\/three(?:\.js)?(?:@|\/|$)/.test(pathname)) return false;
  return (
    /\/three(?:@[^/]+)?(?:\/?$|\/(?:\+esm|webgpu|tsl|es\d{4}\/three\.mjs)$|\/(?:build|examples\/jsm|addons|src)\/)/.test(
      pathname
    ) || /\/three(?:\.(?:module|webgpu|core|tsl))?(?:\.min)?\.js$/.test(pathname)
  );
}

const legacyEntries = [];
function audit(entry) {
  const [path, { inputs, imports }] = Object.entries(metafile.outputs).find(
    ([, output]) => output.entryPoint === entry
  );
  const bundle = outputFiles.find((file) => file.path === resolve(path));
  const rawBytes = Object.values(raw.outputs).find((output) => output.entryPoint === entry).bytes;
  if (!readFileSync(path).equals(bundle.contents)) throw Error('Stale Babylon output: ' + path);
  const three = (file) => file.includes('node_modules/three/');
  const modules = Object.keys(inputs);
  const importers = modules
    .filter((file) => file.startsWith('src/') && metafile.inputs[file].imports.some((i) => three(i.path)))
    .sort();
  const report = {
    entry,
    rawBytes,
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
  const externalCount = imports.filter(externalThree).length;
  if (externalCount) report.externalThreeImports = externalCount;
  if (
    externalCount ||
    report.threeBytes ||
    report.sharedImporters.length ||
    report.directImports.length ||
    report.legacyLoaders.length ||
    modules.includes('src/main.js') ||
    modules.some((file) => three(file) && (file.includes('/build/') || file.endsWith('/WebGLRenderer.js')))
  ) {
    legacyEntries.push(entry);
  }

  return report;
}

// Preserve the historical top-level game.js fields for existing readers.
const entries = options.entryPoints.map(audit);
const report = { ...entries.find((item) => item.entry === 'src/babylon/game.js'), entries };
const json = JSON.stringify(report, null, 2);
console.log(json);
if (process.argv[2]) writeFileSync(process.argv[2], json);
if (legacyEntries.length) throw Error('Unexpected legacy dependency in ' + legacyEntries.join(', '));
