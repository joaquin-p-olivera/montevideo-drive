import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// A second set of smaller, angled leaf clusters attached to each of
// the forty primary sprays. Preserve the original five limbs and
// the bounding envelope used for near and distant culling.
export function secondaryForks(geometry) {
  const fork = geometry.clone();
  fork.setIndex(Array.from(geometry.index.array.slice(0, 40 * 12)));
  for (const name of Object.keys(fork.attributes)) {
    const a = fork.getAttribute(name);
    fork.setAttribute(name, new THREE.BufferAttribute(a.array.slice(0, 40 * 6 * a.itemSize), a.itemSize));
  }
  const { position, spray, color, normal } = fork.attributes;
  const v = new THREE.Vector3(),
    center = new THREE.Vector3(),
    axis = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const k = Math.floor(i / 6);
    center.fromBufferAttribute(spray, i);
    axis.copy(center).normalize();
    const turn = 1.15 + 0.37 * Math.sin(k * 12.1);
    v.fromBufferAttribute(position, i).sub(center).multiplyScalar(0.71);
    v.applyAxisAngle(axis, turn).addScaledVector(center, 1.13);
    const s = Math.max(1, Math.hypot(v.x, v.z));
    position.setXYZ(i, v.x / s, THREE.MathUtils.clamp(v.y, -1, 1), v.z / s);
    v.normalize();
    normal.setXYZ(i, v.x, v.y, v.z);
    color.setXYZ(i, color.getX(i) * 1.25, color.getY(i) * 1.19, color.getZ(i) * 0.84);
  }
  const result = mergeGeometries([geometry, fork]);
  fork.dispose();
  return result;
}

// Preserve gaps between leaves when mipmapping a photographic silhouette.
// The local branch scan has 55% occupancy against sky, median RGB 79/91/41.
export function vegetation(scene, local, production = false) {
  if (local) {
    local.colorSpace = THREE.SRGBColorSpace;
    local.anisotropy = 4;
  }
  scene.traverse((mesh) => {
    if (mesh.name !== 'tree-crowns' || !mesh.userData.instanceLOD?.near) return;
    const geometry = mesh.geometry;
    mesh.geometry = secondaryForks(geometry);
    geometry.dispose();
    // Both LODs share this pair of materials. Never replace only their
    // colour map or the shadows retain the old alpha cutout.
    if (local) mesh.material.map = mesh.customDepthMaterial.map = local;
    const mat = mesh.material;
    mat.alphaTest = mesh.customDepthMaterial.alphaTest = 0.31;
    // The canopy texture is linear here. Raise the midtones in the
    // original leaf scan without clipping the sunlit branch tips.
    // The April source contains gold highlights. Neutralise them before
    // applying summer species tints and the existing transmission shader.
    if (local) mat.color.setRGB(0.68, 0.94, 1.28);
    else if (production) mat.color.setRGB(1.24, 1.14, 1.21);
    else mat.color.setRGB(1.48, 1.33, 0.94);
    mat.roughness = 0.73;
    if (production) {
      for (const m of [mat, mesh.customDepthMaterial]) {
        m.defines = { ...m.defines, SOFT_FORKS: 1 };
        m.needsUpdate = true;
      }
    }
  });
}
