// Keep the historical screenshot harness out of Pages, even after a local full build.
import { cp, copyFile, mkdir } from 'node:fs/promises';
import { join, relative } from 'node:path';

const output = process.argv[2];
if (!output) throw new Error('Pass a new staging directory');
await mkdir(output);
const excluded = new Set([
  'app.js',
  'escena.html',
  'escena.js',
  'rivera-gpu.js',
  'rivera-gpu.html',
  'index.html',
]);
await cp('public', output, {
  recursive: true,
  filter: (path) => !excluded.has(relative('public', path)),
});
await copyFile('tools/babylon/index.html', join(output, 'index.html'));
// Old bookmarks still open a Rivera comparison without downloading the retired engine.
for (const name of ['escena.html', 'rivera-gpu.html']) {
  await copyFile('tools/babylon/rivera.html', join(output, name));
}
