import * as Geo from './geometry/index.js';

// Shared by the two road surfaces and the markings. White is not a
// neutral height, so use midpoint grey if compressed textures fail.
const neutral = new Geo.Raster(new Uint8Array([128]), 1, 1, Geo.red);
neutral.needsUpdate = true;
export const roadUniforms = {
  uWear: { value: 0 },
  uWaterFinish: { value: 0 },
  uAggregate: { value: neutral },
  uDrainage: { value: neutral },
  uWet: { value: 0 },
  uRoadMirror: { value: null },
  uRoadProjection: { value: new Geo.Pose() },
  uRoadPlane: { value: new Geo.Tuple() },
  uMirrorWeight: { value: 0 },
};
