import * as THREE from 'three';

// A camera-visible batch spanning several blocks used to submit every
// instance to both maps. Three r187 tests each shadow camera's layers and
// calls intersectsFrustum before uploading instance attributes. A dedicated
// matrix stream per cascade keeps the colour and mirror batches untouched.
const FAR = 27,
  CLOSE = 28;
const transform = new THREE.Matrix4(),
  sphere = new THREE.Sphere();

function casterBatch({ mesh, n, src, packed }, layer) {
  const batch = new THREE.InstancedMesh(mesh.geometry, mesh.material, n);
  batch.name = (layer === CLOSE ? 'Near shadow ' : 'Far shadow ') + mesh.name;
  batch.userData.shadowOnly = true;
  batch.layers.set(layer);
  batch.castShadow = true;
  batch.customDepthMaterial = mesh.customDepthMaterial;
  batch.matrixAutoUpdate = false;
  batch.count = 0;
  batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const ids = new Int32Array(n).fill(-1);
  const bounds = mesh.geometry.boundingSphere.clone();
  // canopy.js constrains tree sprays to the unit cylinder before adding
  // world-space wind. Palm blades can also bend by 0.12 in local space.
  if (mesh.name === 'tree-crowns') {
    bounds.center.set(0, 0, 0);
    bounds.radius = Math.SQRT2;
  }
  if (mesh.name === 'palm-crowns') bounds.radius += 0.12;

  batch.intersectsFrustum = function (frustum) {
    let count = 0,
      changed = false;
    for (let i = 0; i < mesh.count; i++) {
      // Until the first cull the stream is still in original order.
      const id = packed[i] < 0 ? i : packed[i];
      transform.fromArray(src, 16 * id);
      sphere.copy(bounds).applyMatrix4(transform);
      sphere.radius += 0.3; // maximum wind displacement plus a numerical guard
      sphere.applyMatrix4(mesh.matrixWorld);
      if (!frustum.intersectsSphere(sphere)) continue;
      if (ids[count] !== id) {
        ids[count] = id;
        batch.setMatrixAt(count, transform);
        changed = true;
      }
      count++;
    }
    batch.count = count;
    if (changed) {
      const a = batch.instanceMatrix;
      a.clearUpdateRanges();
      a.addUpdateRange(0, 16 * count);
      a.needsUpdate = true;
    }
    return count > 0;
  };
  return batch;
}

export function cullShadowCasters(culler, farSun, closeSun) {
  // Keep layer zero on both cameras. Dynamic vehicles, pedestrians, the
  // player and all other ordinary casters continue to draw unchanged.
  farSun.shadow.camera.layers.enable(FAR);
  closeSun.shadow.camera.layers.enable(CLOSE);
  for (const item of culler.items) {
    const { mesh, streams } = item;
    // Only known static geometry. Per-instance custom attributes would
    // need their own permutation. Live actors are never in this culler.
    if (
      !mesh.castShadow ||
      streams.length ||
      mesh.morphTexture ||
      !/^(vehicle-(body|paint|glass)|(tree|palm)-(trunks|crowns))$/.test(mesh.name)
    )
      continue;
    mesh.castShadow = false;
    mesh.add(casterBatch(item, FAR), casterBatch(item, CLOSE));
  }
}
