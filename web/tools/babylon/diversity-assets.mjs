import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('../../../art/characters/', import.meta.url));
// Keep the source Rocketbox files intact. Append a standard normalized byte
// attribute to the body so all three index sets use the same occlusion bake.
function shade(source, ao) {
  const data = gunzipSync(source);
  const offset = 20 + data.readUInt32LE(12);
  const doc = JSON.parse(data.toString('utf8', 20, offset));
  const body = doc.meshes[0].primitives[0];
  const count = doc.accessors[body.attributes.POSITION].count;
  if (ao.length !== count) throw Error('Rebake the character occlusion for this topology');
  const bin = data.subarray(offset + 8);
  const colors = Buffer.alloc(count * 4, 255);
  for (const [i, v] of ao.entries()) colors.fill(v, i * 4, i * 4 + 3);
  const bufferView =
    doc.bufferViews.push({
      buffer: 0,
      byteOffset: bin.length,
      byteLength: colors.length,
      byteStride: 4,
      target: 34962,
    }) - 1;
  body.attributes.COLOR_0 =
    doc.accessors.push({ bufferView, componentType: 5121, normalized: true, count, type: 'VEC3' }) - 1;
  const length = (doc.buffers[0].byteLength = bin.length + colors.length);
  const json = Buffer.from(JSON.stringify(doc));
  const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
  json.copy(padded);
  const header = data.subarray(0, 20);
  header.writeUInt32LE(28 + padded.length + length, 8);
  header.writeUInt32LE(padded.length, 12);
  const chunk = data.subarray(offset, offset + 8);
  chunk.writeUInt32LE(length, 0);
  return gzipSync(Buffer.concat([header, padded, chunk, bin, colors]), { level: 9 });
}

export async function publishCast(output, shadows = true) {
  const manifest = join(root, 'diversity/cast.json');
  const pages = JSON.parse(await readFile(manifest, 'utf8'));
  const bake = shadows
    ? JSON.parse(gunzipSync(await readFile(join(root, 'diversity/occlusion.json.gz'))))
    : null;
  await mkdir(output, { recursive: true });
  for (const [i, page] of pages.entries()) {
    const folder = join(output, String(i));
    const source = join(root, i ? 'diversity' : 'crowd', 'assets');
    await mkdir(folder, { recursive: true });
    for (const file of page.images) await copyFile(join(source, file), join(folder, file));
    for (const actor of page.actors) {
      const input = await readFile(join(source, actor.file));
      const result = bake ? shade(input, Buffer.from(bake[actor.key], 'base64')) : input;
      actor.bytes = result.length;
      await writeFile(join(folder, actor.file), result);
    }
  }
  await copyFile(join(root, 'crowd/ROCKETBOX-LICENSE.md'), join(output, 'LICENSE.md'));
  await writeFile(join(output, 'cast.json'), JSON.stringify(pages));
}
