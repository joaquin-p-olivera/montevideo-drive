// Logical image storage. Compressed textures carry their own mip chain.
// For regular cube textures we store the base separately from manual mips.
export function estimateTexture(texture) {
  const image = texture.isCubeTexture ? texture.image?.[0] : texture.image;
  let width = image?.width,
    height = image?.height,
    depth = image?.depth ?? 1;
  if (![width, height, depth].every((n) => Number.isSafeInteger(n) && n > 0)) return null;
  const faces = texture.isCubeTexture ? 6 : 1;
  const manual = texture.isCompressedCubeTexture ? image.mipmaps : texture.mipmaps;
  const levels = manual.length
    ? manual.length + (texture.isCubeTexture && !texture.isCompressedCubeTexture ? 1 : 0)
    : texture.generateMipmaps
      ? 1 + Math.floor(Math.log2(Math.max(width, height)))
      : 1;

  let bytes = 0;
  try {
    for (let i = 0; i < levels; ++i) {
      bytes +=
        faces *
        depth *
        (texture.isCompressedTexture
          ? Math.ceil(width / 4) * Math.ceil(height / 4) * 16
          : width * height * (texture.format === 'r' ? 1 : 4));
      width = Math.max(1, Math.floor(width / 2));
      height = Math.max(1, Math.floor(height / 2));
      if (texture.isData3DTexture) depth = Math.max(1, Math.floor(depth / 2));
    }
  } catch {
    // The inventory cannot describe all GPU formats (for example depth textures).
    return null;
  }
  return bytes;
}

// Single inventory snapshot, not a per-frame GPU allocation measurement.
// Include offscreen meshes because hiding objects does not release their storage.
export function sceneBudget(scene) {
  const geometries = new Set(),
    buffers = new Set(),
    textures = new Set(),
    materials = new Set();
  let geometryBytes = 0,
    textureBytes = 0,
    triangles = 0,
    unknownTextures = 0;
  function buffer(attribute) {
    const storage = attribute?.isInterleavedBufferAttribute ? attribute.data : attribute;
    if (!storage?.array || buffers.has(storage)) return;
    buffers.add(storage);
    geometryBytes += storage.array.byteLength;
  }
  function texture(value) {
    if (!value?.isTexture || textures.has(value)) return;
    textures.add(value);
    const bytes = estimateTexture(value);
    if (bytes === null) ++unknownTextures;
    else textureBytes += bytes;
  }
  function material(mat) {
    if (!mat || materials.has(mat)) return;
    materials.add(mat);
    for (const value of Object.values(mat)) texture(value);
    for (const { value } of Object.values(mat.uniforms ?? {})) {
      if (Array.isArray(value)) value.forEach(texture);
      else texture(value);
    }
  }
  texture(scene.environment);
  texture(scene.background);
  scene.traverse((object) => {
    const geometry = object.geometry;
    if (geometry && !geometries.has(geometry)) {
      geometries.add(geometry);
      buffer(geometry.index);
      Object.values(geometry.attributes).forEach(buffer);
      for (const group of Object.values(geometry.morphAttributes)) group.forEach(buffer);
    }
    if (object.isMesh) {
      const vertices = geometry.index?.count ?? geometry.attributes.position?.count ?? 0;
      const { start, count } = geometry.drawRange;
      const active = Math.max(0, Math.min(vertices - start, count));
      triangles += Math.floor(active / 3) * (object.isInstancedMesh ? object.count : 1);
      buffer(object.instanceMatrix);
      buffer(object.instanceColor);
    }
    if (Array.isArray(object.material)) object.material.forEach(material);
    else material(object.material);
  });
  return {
    geometryBytes,
    textureBytes,
    triangles,
    unknownTextures,
    geometries: geometries.size,
    textures: textures.size,
  };
}
