import * as THREE from 'three';
import { roadField } from './road-field.mjs';
export function roadWear(size, network) {
  const { data, width: nx, height: ny } = roadField(size, network);
  const mask = new THREE.DataTexture(data, nx, ny, THREE.RedFormat);
  mask.magFilter = THREE.LinearFilter;
  mask.minFilter = THREE.LinearMipmapLinearFilter;
  mask.generateMipmaps = true;
  mask.needsUpdate = true;
  return mask;
}
