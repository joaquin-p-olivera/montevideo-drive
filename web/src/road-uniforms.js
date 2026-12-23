import * as THREE from 'three';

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
