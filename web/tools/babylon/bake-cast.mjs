// Run from web/ with Blender installed. Give the BVH the same fitted neutral
// pose as the game, including its joint-mounted garments.
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { NullEngine, Scene, Vector3 as V } from '@babylonjs/core';
import { catalog } from '../../src/babylon/cast.js';
import { loadCivilian } from '../../src/babylon/civilian.js';
import { publishCast } from './diversity-assets.mjs';

const tmp = await mkdtemp(join(tmpdir(), 'p3d-'));
const engine = new NullEngine();
try {
  await publishCast(join(tmp, 'babylon/diversity'), false);
  globalThis.fetch = async (path) => new Response(await readFile(join(tmp, path)));
  for (let page = 0; page < 4; page++) {
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const get = await catalog(scene);
    for (let i = 0; i < 8; i++) {
      const look = await get(page * 8 + i);
      const actor = await loadCivilian(scene, 'commuter', null, look);
      const body = actor.assets.meshes.find((m) => m.material === look.materials.body);
      for (const node of actor.assets.transformNodes) node.computeWorldMatrix(true);
      actor.rig.prepare(true);
      const parts = [body, ...actor.accessories].map((m) => {
        const mat = m.computeWorldMatrix(true);
        const transform = (a, normal) => {
          const result = [];
          for (let j = 0; j < a.length; j += 3) {
            const v = V.FromArray(a, j);
            result.push(
              normal
                ? V.TransformNormal(v, mat).normalize().asArray()
                : V.TransformCoordinates(v, mat).asArray()
            );
          }
          return result;
        };
        return {
          points: transform(m.getPositionData(!!m.skeleton)),
          normals: m === body ? transform(m.getNormalsData(true), true) : [],
          indices: Array.from(m.getIndices()),
        };
      });
      await writeFile(join(tmp, look.entry.key + '.json'), JSON.stringify(parts));
    }
    scene.dispose();
  }
  execFileSync(
    'blender',
    [
      '-b',
      '-t',
      '2',
      '--python-exit-code',
      '1',
      '--python',
      '../art/characters/diversity/occlusion.py',
      '--',
      tmp,
    ],
    { stdio: 'inherit' }
  );
} finally {
  engine.dispose();
  await rm(tmp, { recursive: true, force: true });
}
