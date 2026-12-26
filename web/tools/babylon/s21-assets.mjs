// Build only the four nearby actors. Never publish the prototype viewers,
// unused LODs or development files. Run from web for a local preview:
// node tools/babylon/s21-assets.mjs [path/to/art/vehicles]
import { copyFile, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const art = fileURLToPath(new URL('../../../art/', import.meta.url));
const vehicles = ['civil-0.glb', 'taxi-0.glb'];
const people = ['jacket.glb', 'scarf.glb', 'ROCKETBOX-LICENSE.md'];

export async function stageActors(root, vehicleDir = join(art, 'vehicles')) {
  const dest = join(root, 'models', 's21');
  const files = {};
  await mkdir(dest, { recursive: true });
  async function publish(dir, name) {
    const source = join(dir, name);
    files[name] = (await stat(source)).size;
    await copyFile(source, join(dest, name));
  }
  for (const name of people) await publish(join(art, 'characters', 'v2'), name);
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
  const manifest = { vehicles: available, files };
  await writeFile(join(dest, 'manifest.json'), JSON.stringify(manifest));
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(await stageActors('public', process.argv[2]));
}
