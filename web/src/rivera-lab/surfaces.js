import { retailStrips } from './strips.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadTiled } from '../exterior.js';
import { displayBays } from './display.js';

// Local metres in the surveyed TaTa frame. The plinth, canopy and window
// reveals follow the existing openings, leaving their glass and signs free.
export function surfaces(scene, glazing) {
  const openings = glazing.userData.shopOpenings;
  const anchor = openings[displayBays(openings).indexOf(true)];
  if (!anchor) throw Error('Missing Solano display datum');
  const base = anchor.position[1] - 1.65;
  const frame = new THREE.Group();
  frame.name = 'Rivera lab · exterior finishes';
  frame.position.set(
    -33.72234 - 0.59271852 * 94 - 0.80540968 * 29,
    base,
    -116.12997 - 0.80540968 * 94 + 0.59271852 * 29
  );
  frame.rotation.y = Math.atan2(0.59271852, 0.80540968);
  const concrete = new THREE.MeshStandardMaterial({
    map: loadTiled('concrete_pavement_diff'),
    normalMap: loadTiled('concrete_pavement_nor', false),
    roughnessMap: loadTiled('concrete_pavement_rough', false),
    roughness: 0.92,
    normalScale: new THREE.Vector2(0.53, 0.53),
    color: 0x989895,
  });
  const render = new THREE.MeshStandardMaterial({
    map: loadTiled('clay_plaster_diff'),
    normalMap: loadTiled('clay_plaster_nor', false),
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.81,
  });
  // Remove the warm cast of the raw clay scan (linear RGB mean .171, .102, .041).
  render.color.setRGB(0.53 / 0.171, 0.52 / 0.102, 0.48 / 0.041);
  const alloy = new THREE.MeshStandardMaterial({ color: 0x59616b, metalness: 0.58, roughness: 0.36 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x27282b, metalness: 0.32, roughness: 0.52 });
  const batches = new Map();
  function strip(side, material, x, y, z, w, h, d) {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (x + w * uv.getX(i)) / 1.8, (y + h * uv.getY(i)) / 1.8);
    }
    g.translate(x, y, -z);
    if (side) g.rotateY(-Math.PI / 2).translate(18, 0, 0);
    if (!batches.has(material)) batches.set(material, []);
    batches.get(material).push(g);
  }
  retailStrips(strip, { render, concrete, alloy, trim });
  for (const [mat, list] of batches) {
    const mesh = new THREE.Mesh(mergeGeometries(list), mat);
    mesh.receiveShadow = true;
    frame.add(mesh);
    for (const item of list) item.dispose();
  }
  scene.add(frame);
}
