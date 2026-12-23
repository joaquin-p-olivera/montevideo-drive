import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const source = 'src/centro';
const batches = [1, 653];
const { outputFiles } = await build({
  entryPoints: [source + '/viewer.js'],
  bundle: true,
  format: 'iife',
  minify: true,
  target: 'es2020',
  write: false,
});
const template = await readFile(source + '/index.html', 'utf8');
const license = await readFile('node_modules/@babylonjs/core/license.md', 'utf8');
for (const batch of batches) {
  const target = 'public/centro/lote-' + batch;
  const review = JSON.parse(await readFile(source + '/review-' + batch + '.json', 'utf8'));
  const recovery = JSON.parse(await readFile(source + '/recovery-' + batch + '.json', 'utf8'));
  if (
    review.batch !== batch ||
    recovery.batch !== batch ||
    recovery.originalRevision !== review.revision ||
    Object.keys(recovery.walls).length !== review.walls.length ||
    review.walls.some((wall) => !recovery.walls[wall.wallId])
  )
    throw Error('Mismatched Centro comparison');
  review.recovery = recovery;
  const assets = Object.values(review.lods);
  if (recovery.near) assets.push(recovery.near);
  for (const { path, sha256 } of assets) {
    const bytes = await readFile(target + '/' + path);
    if (createHash('sha256').update(bytes).digest('hex') !== sha256)
      throw Error('Unexpected inspection mesh: ' + path);
  }
  const links = batches.map(
    (id) => `<a href="../lote-${id}/" ${id === batch ? 'aria-current="page"' : ''}>Lote ${id}</a>`
  );
  await writeFile(
    target + '/index.html',
    template
      .replaceAll('BATCH_ID', String(batch))
      .replace('BATCH_LINKS', () => links.join(' '))
      .replace('REVIEW_DATA', () => JSON.stringify(review).replaceAll('<', '\\u003c'))
      .replace('BABYLON_LICENSE', () => license)
      .replace('/* VIEWER_BUNDLE */', () => outputFiles[0].text)
  );
}
