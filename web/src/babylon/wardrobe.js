import { Texture, PBRMaterial } from '@babylonjs/core';
import { lightTraveler } from './wall-bounce.js';
import { level } from '../../../art/characters/crowd/levels.mjs';
export function shared(scene, page, path = './assets/') {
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
  hair.roughness = page.groomed ? 0.79 : 1;
  if (page.groomed) hair.metallicF0Factor = 0.62;
  hair.backFaceCulling = false;
  // Both sides of each groomed card carry outward-facing normals.
  hair.twoSidedLighting = !page.groomed;
  hair.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
  hair.alphaCutOff = page.groomed ? 0.44 : 0.38;
  lightTraveler(scene, body);
  lightTraveler(scene, hair);
  return { body, hair };
}
export async function packed(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error(url);
  // Some servers already send Content-Encoding: gzip.
  const raw = await response.arrayBuffer();
  const data =
    new Uint8Array(raw)[0] === 31
      ? await new Response(new Response(raw).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
      : raw;
  const size = new DataView(data).getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, size)));
  return { data, doc, size };
}
export function applyAtlas(model, materials, { data, doc, size }, omitIndices = 0) {
  const meshes = model.meshes.filter((m) => m.skeleton);
  let packBounds;
  const streams = meshes.map((mesh) => {
    const old = mesh.material;
    const idx = old.name === 'body' ? 0 : 1;
    mesh.material = materials[old.name];
    old.dispose();
    const part = doc.meshes[0].primitives[idx];
    if (part.extras.bodyMinZ !== undefined) {
      // The distant pack fits inside the original rig sphere. Keep that
      // sphere for camera culling and extend only the distant caster box.
      const bounds = mesh.getBoundingInfo();
      const far = bounds.minimum.clone();
      const near = far.clone();
      near.z = part.extras.bodyMinZ;
      bounds.reConstruct(near, bounds.maximum, mesh.getWorldMatrix());
      if (!omitIndices)
        packBounds = (distant) =>
          bounds.boundingBox.reConstruct(distant ? far : near, bounds.maximum, mesh.getWorldMatrix());
    }
    return [part.indices, ...part.extras.lod].map((id) => {
      const a = doc.accessors[id];
      const count = idx === 0 && id === part.extras.lod[1] ? a.count - omitIndices : a.count;
      return new Uint16Array(data, 28 + size + doc.bufferViews[a.bufferView].byteOffset, count).slice();
    });
  });
  let current;
  function update(distance, forced) {
    const next = forced ?? level(distance, current);
    if (next !== current) {
      if (current !== undefined || next !== 0) meshes.forEach((m, i) => m.setIndices(streams[i][next]));
      if (packBounds && (next === 2) !== (current === 2)) packBounds(next === 2);
      current = next;
    }
    return current;
  }
  return update;
}
