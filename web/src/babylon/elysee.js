import { coachFinish } from './coach-finish.js';
import { hinges, splitDoors } from './elysee-doors.js';
import { Mesh, VertexData, PBRMaterial, Color3, Texture } from '@babylonjs/core';
import { assetStreams } from './asset-streams.js';

// The GLB is baked in the game's right-handed body frame (+X forward).
// Preserve the atlas orientation and linear vertex colours from the source.
export function elyseeParts(scene, root, shadow, bytes, articulate = false) {
  const { parts, json, slice } = assetStreams(bytes, true);
  const atlas = json.images[0];
  const texture = Texture.LoadFromDataString(
    'elysee.png',
    slice(atlas.bufferView),
    scene,
    false,
    false,
    false
  );
  const axles = root.getChildren((n) => n.name === 'Axle');
  for (const mesh of root.getChildMeshes()) {
    if (mesh.name === 'contact' || mesh.isAnInstance) continue;
    shadow.removeShadowCaster(mesh);
    mesh.dispose();
  }
  const lamps = {};
  const doors = articulate ? hinges(scene, root) : null;
  const steering = articulate ? new Mesh('C-Elysée steering wheel', scene) : null;
  let triangles = 0;
  for (const { name, node, geometry, material } of parts) {
    const mesh = new Mesh('C-Elysée ' + name, scene);
    const { position, normal, color, uv } = geometry.attributes;
    const data = new VertexData();
    data.positions = position.array;
    data.normals = normal.array;
    data.indices = geometry.index.array;
    if (uv) data.uvs = uv.array;
    data.colors = new Float32Array(position.count * 4);
    for (let i = 0; i < position.count; i++) {
      data.colors[4 * i] = color.getX(i);
      data.colors[4 * i + 1] = color.getY(i);
      data.colors[4 * i + 2] = color.getZ(i);
      data.colors[4 * i + 3] = 1;
    }

    const mat = new PBRMaterial(mesh.name, scene);
    mesh.material = mat;
    const p = material.pbrMetallicRoughness;
    mat.metallic = p.metallicFactor;
    mat.roughness = p.roughnessFactor;
    if (p.baseColorTexture) mat.albedoTexture = texture;
    if (p.baseColorFactor) {
      mat.albedoColor = Color3.FromArray(p.baseColorFactor);
      mat.alpha = p.baseColorFactor[3];
      mat.needDepthPrePass = mat.alpha < 1;
    }
    const coat = material.extensions?.KHR_materials_clearcoat;
    if (coat) {
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = coat.clearcoatFactor;
      mat.clearCoat.roughness = coat.clearcoatRoughnessFactor;
    }
    if (material.emissiveTexture) {
      mat.emissiveTexture = texture;
      mat.emissiveColor = Color3.FromArray(material.emissiveFactor);
    }
    mat.backFaceCulling = !material.doubleSided;
    if (name === 'Paint') {
      mat.metallic = 0.23;
      mat.roughness = 0.31;
    }
    if (name.endsWith('Left') || name.endsWith('Right')) coachFinish(mat, 'wheel');
    else
      coachFinish(
        mat,
        { Cabin: 'cabin', Lights: 'lens', Tail: 'lens', Glass: 'glass', Paint: 'paint' }[name],
        [0.988, 1.39]
      );
    mesh.receiveShadows = true;
    if (name !== 'Glass') shadow.addShadowCaster(mesh);
    if (name === 'Lights') lamps.front = mat;
    if (name === 'Tail') lamps.rear = mat;
    const [x, y, z] = node.translation;
    if (name.endsWith('Left') || name.endsWith('Right')) {
      // Axle mirrors its left child. Both GLB wheels are already sided.
      const axle = axles.find((a) => a.position.x * x > 0 && a.position.z * z > 0);
      if (!axle || Math.hypot(axle.position.x - x, axle.position.y - y, axle.position.z - z) > 0.001)
        throw Error('C-Elysée wheel pivot mismatch: ' + name);
      mesh.parent = axle;
      if (z < 0) mesh.rotation.y = Math.PI;
    } else mesh.parent = root;
    const body = splitDoors(name, data, mesh, doors, shadow, steering);
    body.applyToMesh(mesh);
    triangles += body.indices.length / 3;
  }
  if (doors)
    for (const door of doors)
      for (const part of door.getChildMeshes()) triangles += part.getTotalIndices() / 3;
  if (steering) triangles += steering.getTotalIndices() / 3;
  return { triangles, doors, steering, ...lamps };
}
