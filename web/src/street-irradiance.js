import * as THREE from 'three';
import { irradianceField } from './irradiance-field.mjs';
export function streetIrradiance(g, meshes, city) {
  const field = irradianceField(g, meshes, city);
  const map = new THREE.DataTexture(field.data, g.nx, g.ny);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  return {
    map,
    update(sun) {
      field.update(sun);
      map.needsUpdate = true;
    },
  };
}
