import { LoadAssetContainerAsync, Matrix, Quaternion, Vector3 } from '@babylonjs/core';

const distances = {
  apartments: [32, 78, 260],
  windows: [18, 42, 156],
  entrances: [16, 44, 156],
  balconies: [22, 54, 156],
  trees: [26, 62, 210],
  bins: [14, 36, 105],
};

// Use a wider exit radius so the same pane and frame stay together when
// the camera moves back and forth at the edge of a tier.
export function detailAt(family, distance, previous = 3) {
  const bands = distances[family];
  for (let i = 0; i < bands.length; i++) {
    if (distance < bands[i] + (previous <= i ? 5 : 0)) return i;
  }
  return 3;
}

export function blockTransform({ x, y, z, scale, yaw }) {
  return Matrix.Compose(
    new Vector3(...scale),
    Quaternion.RotationYawPitchRoll(yaw, 0, 0),
    new Vector3(x + 116, z - 15, 188 - y)
  );
}

function finish(material) {
  if (material.name === 'Pane') {
    material.albedoTexture = null;
    material.metallicTexture = null;
    material.albedoColor.set(0.14, 0.21, 0.24);
    material.metallic = 0.15;
    material.roughness = 0.19;
    material.alpha = 0.34;
  } else {
    // The glTF loader already assigns the packed G roughness / B metal
    // and the tangent normal in linear space. Keep the atlas UVs intact.
    if (material.bumpTexture) material.bumpTexture.level = 0.74;
    material.enableSpecularAntiAliasing = true;
    material.metallicF0Factor = 0.56;
  }
  for (const map of material.getActiveTextures()) map.anisotropicFilteringLevel = 4;
  return material;
}

async function layer(scene, shadow, finishes, sites, lod) {
  const { family, model } = sites[0];
  const url = './models/buceo/solano/' + family + '/' + model + '-' + lod + '.glb';
  const kit = await LoadAssetContainerAsync(url, scene, { pluginExtension: '.glb' });
  const parts = kit.meshes.filter((mesh) => mesh.getTotalVertices());
  const matrices = new Float32Array(sites.length * 16);
  let triangles = 0;
  kit.addAllToScene();
  for (const mesh of parts) {
    // Each source has a single identity node in our right-handed scene.
    mesh.parent = null;
    mesh.setEnabled(false);
    mesh.isPickable = false;
    const source = mesh.material;
    const key = family + '/' + source.name;
    if (!finishes.has(key)) finishes.set(key, finish(source));
    mesh.material = finishes.get(key);
    if (mesh.material !== source) source.dispose();
    mesh.name = model + ' ' + source.name + ' ' + lod;
    mesh.receiveShadows = source.name !== 'Pane';
    if (mesh.receiveShadows && lod < 2) shadow.addShadowCaster(mesh, false);
    mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
    triangles += mesh.getTotalIndices() / 3;
  }
  return {
    triangles,
    parts: parts.length,
    count: 0,
    update() {
      let count = 0;
      for (const site of sites) {
        if (site.lod === lod) site.matrix.copyToArray(matrices, 16 * count++);
      }
      if (!count && !this.count) return;
      this.count = count;
      for (const mesh of parts) {
        mesh.setEnabled(count > 0);
        if (!count) continue;
        mesh.thinInstanceCount = count;
        mesh.thinInstanceBufferUpdated('matrix');
        mesh.thinInstanceRefreshBoundingInfo();
      }
    },
  };
}

export async function installBlock(scene, shadow, placements) {
  const groups = new Map();
  const finishes = new Map();
  for (const site of placements) {
    const key = site.family + '/' + site.model;
    if (!groups.has(key)) groups.set(key, { sites: [], layers: [] });
    groups.get(key).sites.push({ ...site, matrix: blockTransform(site), lod: 3 });
  }
  let residentTriangles = 0;
  for (const { sites, layers } of groups.values()) {
    for (let i = 0; i < 3; i++) {
      const batch = await layer(scene, shadow, finishes, sites, i);
      residentTriangles += batch.triangles;
      layers.push(batch);
    }
  }
  return {
    select(x, y) {
      for (const { sites, layers } of groups.values()) {
        let dirty = false;
        for (const site of sites) {
          const lod = detailAt(site.family, Math.hypot(x - site.x, y - site.y), site.lod);
          if (lod !== site.lod) dirty = true;
          site.lod = lod;
        }
        if (dirty) for (const batch of layers) batch.update();
      }
    },
    stats() {
      const tiers = [0, 0, 0];
      let triangles = 0,
        batches = 0;
      for (const { layers } of groups.values()) {
        layers.forEach((batch, lod) => {
          tiers[lod] += batch.count;
          triangles += batch.triangles * batch.count;
          if (batch.count) batches += batch.parts;
        });
      }
      return {
        sites: placements.length,
        materials: finishes.size,
        residentTriangles,
        tiers,
        triangles,
        batches,
      };
    },
  };
}
