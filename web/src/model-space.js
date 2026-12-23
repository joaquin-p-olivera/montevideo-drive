import * as Geo from './geometry/index.js';

// Local survey metres (east, north, up) to right-handed Y-up coordinates.
export const toModel = (east, north, up) => new Geo.Point(east, up, -north);
