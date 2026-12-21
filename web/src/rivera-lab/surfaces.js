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
  // On the side the coordinate starts at the corner and runs toward Verdi.
  for (const side of [false, true]) {
    const face = (...args) => strip(side, ...args);
    const start = side ? 0 : 3.7,
      end = side ? 10 : 18;
    const bays = side
      ? [
          [0.55, 1.9],
          [2.45, 4.15],
          [4.7, 7.4],
          [7.95, 9.45],
        ]
      : [
          [6.7, 8],
          [8.55, 11.3],
          [11.85, 14.6],
          [15.15, 17.45],
        ];
    let left = side ? start : 6.15;
    for (const [a, b] of [...bays, [end, end]]) {
      if (a > left) face(render, (left + a) / 2, 1.66, 0.102, a - left - 0.009, 2.47, 0.018);
      if (a === end) break;
      face(alloy, (a + b) / 2, 0.426, 0.142, b - a, 0.038, 0.17);
      for (const x of [a + 0.021, b - 0.021]) face(trim, x, 1.64, 0.17, 0.044, 2.39, 0.061);
      face(trim, (a + b) / 2, 2.81, 0.173, b - a, 0.073, 0.064);
      left = b;
    }
    const from = side ? start : 6.15;
    for (let x = from; x < end; x += 1.2) {
      const w = Math.min(1.2, end - x);
      face(concrete, x + w / 2, 0.244, 0.105, w - 0.008, 0.34, 0.022);
    }
    // Flashing at the drip line, panel joints and the deep return in shadow.
    face(trim, (start + end) / 2, 2.852, 0.14, end - start, 0.078, 0.15);
    face(alloy, (start + end) / 2, 2.88, 0.727, end - start, 0.042, 0.043);
    for (let x = start + 0.86; x < end; x += 1.85) face(trim, x, 2.858, 0.41, 0.011, 0.013, 0.56);
    // Narrow folds within the surveyed parapet, leaving the existing ribs.
    for (let x = start + 0.25; x < end - 0.09; x += 0.28) face(alloy, x, 4.787, 0.157, 0.053, 2.04, 0.048);
  }
  for (const [mat, list] of batches) {
    const mesh = new THREE.Mesh(mergeGeometries(list), mat);
    mesh.receiveShadow = true;
    frame.add(mesh);
    for (const item of list) item.dispose();
  }
  scene.add(frame);
}
