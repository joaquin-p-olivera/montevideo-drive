import { Vector3 } from 'three';

// Local survey metres (east, north, up) to right-handed Y-up coordinates.
export const toModel = (east, north, up) => new Vector3(east, up, -north);
