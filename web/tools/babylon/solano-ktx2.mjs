// Optional parallel package. Leave the PNG control and the production Play path intact.
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { build } from 'esbuild';

const extension = 'KHR_texture_basisu';

// Keep every BIN byte, accessor and material, including the original PNG source.
export function withBasis(data, selected) {
  const end = 20 + data.readUInt32LE(12);
  const doc = JSON.parse(data.subarray(20, end));
  const added = new Map();
  for (const texture of doc.textures) {
    const uri = doc.images[texture.source].uri;
    if (!selected.has(uri)) continue;
    if (!added.has(uri)) {
      added.set(uri, doc.images.length);
      doc.images.push({ uri: uri.replace(/\.png$/, '.ktx2'), mimeType: 'image/ktx2' });
    }
    texture.extensions ??= {};
    texture.extensions[extension] = { source: added.get(uri) };
  }
  if (!added.size) return data;
  doc.extensionsUsed ??= [];
  doc.extensionsUsed.push(extension);
  const json = Buffer.from(JSON.stringify(doc));
  const length = Math.ceil(json.length / 4) * 4;
  const result = Buffer.concat([
    data.subarray(0, 20),
    json,
    Buffer.alloc(length - json.length, 32),
    data.subarray(end),
  ]);
  result.writeUInt32LE(result.length, 8);
  result.writeUInt32LE(length, 12);
  return result;
}

export async function publishKits(models, source, output) {
  const codec = 'node_modules/@babylonjs/ktx2decoder';
  const target = join(output, 'codec');
  await mkdir(target, { recursive: true });
  await cp(join(codec, 'wasm'), target, { recursive: true });
  for (const file of ['license.md', 'NOTICE.md'])
    await copyFile(join(codec, file), join(target, 'decoder-' + file));
  await build({
    entryPoints: [join(codec, 'index.js')],
    bundle: true,
    minify: true,
    globalName: 'KTX2DECODER',
    outfile: join(target, 'decoder.js'),
  });
  const selected = JSON.parse(await readFile(join(source, 'ktx2/manifest.json')));
  const copied = new Set();
  for (const key of models) {
    const family = posix.dirname(key);
    await mkdir(join(output, family), { recursive: true });
    const data = await readFile(join(source, key));
    const doc = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)));
    const maps = new Set();
    for (const { uri } of doc.images) {
      if (!/^[\w-]+\.png$/.test(uri)) throw Error('Invalid texture in ' + key);
      const image = posix.join(family, uri);
      if (selected[image]) maps.add(uri);
      if (copied.has(image)) continue;
      copied.add(image);
      const bytes = await readFile(join(source, image));
      await writeFile(join(output, image), bytes);
      if (!selected[image]) continue;
      if (createHash('sha256').update(bytes).digest('hex') !== selected[image])
        throw Error('Stale KTX2 for ' + image);
      const ktx = image.replace(/\.png$/, '.ktx2');
      await copyFile(join(source, 'ktx2/maps', ktx), join(output, ktx));
    }
    await writeFile(join(output, key), withBasis(data, maps));
  }
}
