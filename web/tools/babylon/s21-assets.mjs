// Publish the crowd catalog and two optional player vehicles without the viewers.
// Run from web for a local preview:
// node tools/babylon/s21-assets.mjs [path/to/art/vehicles]
import { copyFile, readFile, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const art = fileURLToPath(new URL('../../../art/', import.meta.url));
const vehicles = ['civil-0.glb', 'taxi-0.glb'];
const crowd = join(art, 'characters', 'crowd');

export async function stageActors(root, vehicleDir = join(art, 'vehicles')) {
  const dest = join(root, 'models', 's21');
  const files = {};
  await mkdir(dest, { recursive: true });
  async function publish(dir, name) {
    const source = join(dir, name);
    files[name] = (await stat(source)).size;
    await copyFile(source, join(dest, name));
  }
  const pages = JSON.parse(await readFile(join(crowd, 'pages.json'), 'utf8'));
  const people = JSON.parse(await readFile(join(art, 'characters', 'population', 'people.json'), 'utf8'));
  await publish(crowd, 'ROCKETBOX-LICENSE.md');
  for (const page of pages) {
    for (const entry of page.actors) {
      const { height, bind } = people.find((p) => p.key === entry.key);
      Object.assign(entry, { height, bind });
    }
    for (const name of [...page.images, ...page.actors.map((a) => a.file)])
      if (!files[name]) await publish(join(crowd, 'assets'), name);
  }
  for (const name of ['jacket.glb', 'scarf.glb']) await rm(join(dest, name), { force: true });
  // The two art branches can land in either order. Never advertise a
  // partial pair, including after switching branches in a local preview.
  const models = await Promise.all(
    vehicles.map(async (name) => {
      try {
        return (await stat(join(vehicleDir, name))).isFile();
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return false;
      }
    })
  );
  const available = models.every(Boolean);
  for (const name of vehicles) {
    if (available) await publish(vehicleDir, name);
    else await rm(join(dest, name), { force: true });
  }
  const manifest = { vehicles: available, files, pages };
  await writeFile(join(dest, 'manifest.json'), JSON.stringify(manifest));
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(await stageActors('public', process.argv[2]));
}
