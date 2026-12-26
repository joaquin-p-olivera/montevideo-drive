import { ImportMeshAsync } from '@babylonjs/core';
import { packed, applyAtlas } from '../../../web/src/babylon/wardrobe.js';
export { shared } from '../../../web/src/babylon/wardrobe.js';
export async function load(scene, entry, materials) {
  const pack = await packed('./assets/' + entry.file);
  const { data } = pack;
  const model = await ImportMeshAsync(new Uint8Array(data), scene, {
    pluginExtension: '.glb',
    pluginOptions: { gltf: { animationStartMode: 0 } },
  });
  return { model, update: applyAtlas(model, materials, pack) };
}
