import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const source = 'src/centro';
const target = 'public/centro/lote-1';
const review = JSON.parse(await readFile(source + '/review.json', 'utf8'));
for (const level of ['near', 'far']) {
  const { path, sha256 } = review.lods[level];
  const bytes = await readFile(target + '/' + path);
  if (createHash('sha256').update(bytes).digest('hex') !== sha256)
    throw Error('Unexpected inspection mesh: ' + path);
}
const { outputFiles } = await build({
  entryPoints: [source + '/viewer.js'],
  bundle: true,
  format: 'iife',
  minify: true,
  target: 'es2020',
  write: false,
});
const template = await readFile(source + '/index.html', 'utf8');
const license = await readFile('node_modules/three/LICENSE', 'utf8');
await writeFile(
  target + '/index.html',
  template.replace('THREE_LICENSE', () => license).replace('/* VIEWER_BUNDLE */', () => outputFiles[0].text)
);
