import * as Geo from './geometry/index.js';
import { irradianceField } from './irradiance-field.mjs';
export function streetIrradiance(g, meshes, city) {
  const field = irradianceField(g, meshes, city);
  const map = new Geo.Raster(field.data, g.nx, g.ny);
  map.magFilter = map.minFilter = Geo.smooth;
  return {
    map,
    update(sun) {
      field.update(sun);
      map.needsUpdate = true;
    },
  };
}
