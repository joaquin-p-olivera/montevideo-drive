import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// Index the complete vertex tuple so hard edges, paint seams and glass tints
// survive. Only the distant, stationary fleet can share one non-emissive lens batch.
const indexed = (geometry) => mergeVertices(geometry, Number.EPSILON);

export function optimizeParkedCars(models) {
  const parked = { ...models };
  for (const [name, model] of Object.entries(models)) {
    const far = model.far;
    if (name === 'taxi' || !far || !far.rear) continue;
    // Keep non-enumerable axle coordinates used by wheelPose on uneven roads.
    const copy = Object.defineProperties({}, Object.getOwnPropertyDescriptors(model));
    copy.far = {
      ...far,
      paint: indexed(far.paint),
      body: indexed(far.body),
      glass: indexed(far.glass),
      // Parked lamps stay off at night. Their colors are vertex attributes.
      front: indexed(mergeGeometries([far.front, far.rear])),
      rear: null,
    };
    parked[name] = copy;
  }
  return parked;
}
