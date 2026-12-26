/* global fetch, Response, DecompressionStream, TextDecoder */
import { ImportMeshAsync, Texture, PBRMaterial } from '@babylonjs/core';
import { level } from './levels.mjs';
const path = './assets/';
export function shared(scene, page) {
  const [color, normal, rough, alpha] = page.images.map(
    (file) => new Texture(path + file, scene, false, false)
  );
  const body = new PBRMaterial('body', scene);
  body.albedoTexture = color;
  body.metallic = 0;
  body.roughness = 1;
  normal.gammaSpace = rough.gammaSpace = false;
  body.bumpTexture = normal;
  body.invertNormalMapY = true;
  body.metallicTexture = rough;
  body.useRoughnessFromMetallicTextureAlpha = false;
  body.useRoughnessFromMetallicTextureGreen = true;
  const hair = new PBRMaterial('hair', scene);
  hair.albedoTexture = alpha;
  alpha.hasAlpha = true;
  hair.metallic = 0;
  hair.roughness = 1;
  hair.backFaceCulling = false;
  hair.twoSidedLighting = true;
  hair.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
  hair.alphaCutOff = 0.38;
  return { body, hair };
}
export async function load(scene, entry, materials) {
  const response = await fetch(path + entry.file);
  if (!response.ok) throw Error(entry.file);
  // Some servers already send Content-Encoding: gzip.
  const raw = await response.arrayBuffer();
  const data =
    new Uint8Array(raw)[0] === 31
      ? await new Response(new Response(raw).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
      : raw;
  const size = new DataView(data).getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, size)));
  const model = await ImportMeshAsync(new Uint8Array(data), scene, {
    pluginExtension: '.glb',
    pluginOptions: { gltf: { animationStartMode: 0 } },
  });
  const meshes = model.meshes.filter((m) => m.skeleton);
  const streams = meshes.map((mesh) => {
    const old = mesh.material;
    const idx = old.name === 'body' ? 0 : 1;
    mesh.material = materials[old.name];
    old.dispose();
    const part = doc.meshes[0].primitives[idx];
    return [part.indices, ...part.extras.lod].map((id) => {
      const a = doc.accessors[id];
      return new Uint16Array(data, 28 + size + doc.bufferViews[a.bufferView].byteOffset, a.count).slice();
    });
  });
  let current;
  function update(distance, forced) {
    const next = forced ?? level(distance, current);
    if (next !== current) {
      if (current !== undefined || next !== 0) meshes.forEach((m, i) => m.setIndices(streams[i][next]));
      current = next;
    }
    return current;
  }
  return { model, update };
}
