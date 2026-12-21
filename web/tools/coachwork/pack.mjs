// Run on the Pages staging tree only. Keep the raw GLBs as a fallback.
// Fingerprinting each file avoids invalidating every car after a map update.
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const root = process.argv[2];
assert(root, 'Pass the staging directory');
const dir = join(root, 'models/buceo'),
  manifest = {};
for (const file of (await readdir(dir)).sort()) {
  if (!/^[a-z]+-(street|player)\.glb$/.test(file)) continue;
  const raw = await readFile(join(dir, file));
  const packed = gzipSync(raw, { level: 9 });
  assert.deepEqual(gunzipSync(packed), raw);
  const hash = createHash('sha256').update(packed).digest('hex').slice(0, 16);
  manifest[file] = hash + '.bin';
  await writeFile(join(dir, manifest[file]), packed);
  console.log(file, raw.length, packed.length);
}
assert(Object.keys(manifest).length > 0);
const index = join(root, 'index.html'),
  html = await readFile(index, 'utf8');
const marker = 'window.BUILD_ID = ';
assert(html.includes(marker) && !html.includes('window.FLEET_FILES'));
await writeFile(
  index,
  html.replace(marker, 'window.FLEET_FILES = ' + JSON.stringify(manifest) + '; ' + marker)
);
