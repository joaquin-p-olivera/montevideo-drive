import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { stageActors } from './s21-assets.mjs';

test('Pages publishes the Rocketbox crowd catalog and license with or without V3D', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 's21-stage-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'vehicles');
  const dest = join(root, 'models', 's21');
  const crowd = new URL('../../../art/characters/crowd/', import.meta.url);
  const required = ['ROCKETBOX-LICENSE.md', ...(await readdir(new URL('assets/', crowd)))];
  const check = async (available) => {
    const manifest = await stageActors(root, source);
    assert.equal(manifest.vehicles, available);
    assert.deepEqual(JSON.parse(await readFile(join(dest, 'manifest.json'), 'utf8')), manifest);
    const expected = available ? [...required, 'civil-0.glb', 'taxi-0.glb'] : required;
    assert.deepEqual((await readdir(dest)).sort(), [...expected, 'manifest.json'].sort());
    for (const name of expected) {
      const path = required.includes(name)
        ? new URL((name.endsWith('.md') ? '' : 'assets/') + name, crowd)
        : join(source, name);
      const bytes = await readFile(path);
      assert.equal(manifest.files[name], bytes.length);
      assert.deepEqual(await readFile(join(dest, name)), bytes);
    }
  };
  await check(false);
  await mkdir(source);
  await writeFile(join(source, 'civil-0.glb'), 'sedan');
  await writeFile(join(source, 'taxi-0.glb'), 'taxi');
  await writeFile(join(source, 'taxi-1.glb'), 'unused');
  await check(true);
  await rm(join(source, 'civil-0.glb'));
  await check(false);
});
