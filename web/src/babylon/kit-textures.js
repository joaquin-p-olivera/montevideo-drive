// glTF creates texture wrappers per import, even when Babylon reuses the
// underlying image. After material sharing, release only wrappers owned by
// this kit that no surviving submesh uses. Never dispose a shared atlas.
export function releaseUnusedMaps(kit) {
  const live = new Set();
  for (const mesh of kit.meshes) {
    if (mesh.material) for (const map of mesh.material.getActiveTextures()) live.add(map);
  }
  for (const map of [...kit.textures]) {
    if (!live.has(map)) map.dispose();
  }
}
