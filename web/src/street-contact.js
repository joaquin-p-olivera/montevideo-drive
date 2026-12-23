import { drivewayWear } from './driveway-wear.js';
import * as THREE from 'three';

import { contactField, stampContacts } from './contact-field.mjs';
export function streetContact(city, props, roadAt) {
  const { data: field, width: nx, height: ny } = contactField(city, props);
  const [w, h] = city.size;
  const c = city.arrays.curb_pos;
  const texture = new THREE.DataTexture(field, nx, ny, THREE.RedFormat);
  // One nearest root per 2 m cell. Relative offsets keep the same
  // quantized centre across cell boundaries without another full-size map.
  const rw = Math.ceil(w / 2),
    rh = Math.ceil(h / 2);
  texture.userData.drives = drivewayWear(city.size, c, props.houses?.gates, roadAt);
  texture.userData.roots = new THREE.DataTexture(new Uint8Array(rw * rh * 4), rw, rh);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
export function groundContacts(texture, ground, meshes, stops) {
  stampContacts(texture.image, ground, meshes, stops, texture.userData.roots.image);
  texture.userData.roots.needsUpdate = true;
  texture.needsUpdate = true;
}
