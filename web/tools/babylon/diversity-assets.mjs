import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../art/characters/', import.meta.url));
export async function publishCast(output) {
  const manifest = join(root, 'diversity/cast.json');
  const pages = JSON.parse(await readFile(manifest, 'utf8'));
  await mkdir(output, { recursive: true });
  for (const [i, page] of pages.entries()) {
    const folder = join(output, String(i));
    await mkdir(folder, { recursive: true });
    for (const file of [...page.images, ...page.actors.map((a) => a.file)])
      await copyFile(join(root, i ? 'diversity' : 'crowd', 'assets', file), join(folder, file));
  }
  await copyFile(join(root, 'crowd/ROCKETBOX-LICENSE.md'), join(output, 'LICENSE.md'));
  await copyFile(manifest, join(output, 'cast.json'));
}
