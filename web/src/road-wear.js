import * as Geo from './geometry/index.js';
import { roadField } from './road-field.mjs';
export function roadWear(size, network) {
  const { data, width: nx, height: ny } = roadField(size, network);
  const mask = new Geo.Raster(data, nx, ny, Geo.red);
  mask.magFilter = Geo.smooth;
  mask.minFilter = Geo.mipmap;
  mask.generateMipmaps = true;
  mask.needsUpdate = true;
  return mask;
}
