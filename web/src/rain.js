import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

// Shared by the two road surfaces and the markings. White is not a
// neutral height, so use midpoint grey if compressed textures fail.
const neutral = new THREE.DataTexture(new Uint8Array([128]), 1, 1, THREE.RedFormat);
neutral.needsUpdate = true;
export const roadUniforms = {
  uWear: { value: 0 },
  uWaterFinish: { value: 0 },
  uAggregate: { value: neutral },
  uDrainage: { value: neutral },
  uWet: { value: 0 },
  uRoadMirror: { value: null },
  uRoadProjection: { value: new THREE.Matrix4() },
  uRoadPlane: { value: new THREE.Vector4() },
  uMirrorWeight: { value: 0 },
};

export async function loadDetail(renderer) {
  const loader = new KTX2Loader().setTranscoderPath('./basis/').detectSupport(renderer);
  try {
    await Promise.all(
      ['Aggregate', 'Drainage'].map(async (key) => {
        try {
          const t = await loader.loadAsync('./textures/' + key.toLowerCase() + '.ktx2');
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
          roadUniforms['u' + key].value = t;
        } catch (error) {
          console.warn('Pavement detail unavailable', key, error);
        }
      })
    );
  } finally {
    loader.dispose();
  }
}

// One local plane fitted to the terrain. Fade the image on steep changes
// of grade. Exclude all pavement and glass mirrors from this camera.
export function rainMirror(scene, camera, ground, objects) {
  const layer = 3;
  for (const root of objects)
    root.traverse((o) => {
      if (!o.material?.userData?.pavement && o.name !== 'Solano shop glazing') o.layers.enable(layer);
    });
  const up = new THREE.Vector3(0, 0, 1),
    axis = new THREE.Vector3(),
    center = new THREE.Vector3();
  const inverse = new THREE.Matrix4();
  const u = roadUniforms;
  let mirror;
  return (renderer) => {
    u.uMirrorWeight.value = 0;
    if (!u.uWet.value) return;
    const pos = camera.position;
    const elevation = ground.heightAt(pos.x, -pos.z);
    if (pos.y - elevation > 15) return;
    camera.getWorldDirection(center);
    center.y = 0;
    center.normalize().multiplyScalar(6).add(pos);
    const { x, z } = center;
    const h = (dx, dz) => ground.heightAt(x + dx, -z - dz);
    center.y = h(0, 0);
    axis.set(h(-5, 0) - h(5, 0), 10, h(0, -5) - h(0, 5)).normalize();
    const gap = axis.dot(pos) - axis.dot(center);
    if (gap < 0.18) return;
    if (!mirror) {
      mirror = new Reflector(new THREE.PlaneGeometry(), {
        textureWidth: 768,
        textureHeight: 432,
        multisample: 0,
      });
      mirror.getReflectionCamera(camera).layers.set(layer);
      u.uRoadMirror.value = mirror.material.uniforms.tDiffuse.value;
    }
    mirror.position.copy(center);
    mirror.quaternion.setFromUnitVectors(up, axis);
    mirror.updateMatrixWorld();
    mirror.onBeforeRender(renderer, scene, camera);
    u.uRoadProjection.value
      .copy(mirror.material.uniforms.textureMatrix.value)
      .multiply(inverse.copy(mirror.matrixWorld).invert());
    u.uRoadPlane.value.set(axis.x, axis.y, axis.z, -axis.dot(center));
    u.uMirrorWeight.value = 1 - THREE.MathUtils.smoothstep(gap, 6, 15);
  };
}
