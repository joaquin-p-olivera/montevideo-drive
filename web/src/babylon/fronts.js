import * as T from 'three';
import { surfaces } from '../rivera-lab/surfaces.js';
import { displayBays } from '../rivera-lab/display.js';

// Use the existing surveyed canopy, revised jambs, joints and sills.
// These meshes are local to the commercial corner, not world-space.
export function retail(parts, add) {
  const shop = parts.find((m) => m.userData.shopOpenings);
  const frame = new T.Group();
  surfaces(frame, shop);
  frame.updateMatrixWorld(true);
  frame.traverse((node) => {
    if (!node.isMesh) return;
    const mat = node.material;
    const kind = mat.roughnessMap ? 'plinth' : mat.map ? 'lime' : mat.metalness > 0.5 ? 'flashing' : 'trim';
    add(kind, node.geometry, node.matrixWorld, mat.color);
  });
  gridoSign(parts, add);
}

export function gridoSign(parts, add) {
  // The round sign has two painted faces and an unprinted metal rim.
  for (const mesh of parts.filter((m) => m.name === 'Grido disc' || m.name === 'Grido arm')) {
    mesh.updateMatrix();
    if (!Array.isArray(mesh.material)) {
      add('trim', mesh.geometry, mesh.matrix, mesh.material.color);
      continue;
    }
    for (const group of mesh.geometry.groups) {
      const mat = mesh.material[group.materialIndex];
      const g = mesh.geometry.clone();
      g.setIndex(Array.from({ length: group.count }, (_, i) => group.start + i));
      add(mat.map ? 'roundel' : 'flashing', g, mesh.matrix, mat.color, mat.map?.image);
    }
  }
}

// The solid backs of the surveyed apertures are 3 cm behind the panes.
// Keep the backing and build the layered display outward to the frame.
export function shopLayers(openings, add) {
  const shelves = displayBays(openings);
  const pane = new T.PlaneGeometry(1, 1);
  const box = new T.BoxGeometry();
  openings.forEach(({ position, angle, width: w, height: h, display }, i) => {
    const [x, , z] = position;
    if ((x + 110) ** 2 + (z + 187) ** 2 > 35 ** 2) return;
    const frame = new T.Matrix4().makeRotationY(angle).setPosition(...position);
    function part(kind, color, u, y, out, a, b, d) {
      const g = d ? box : pane;
      const local = new T.Matrix4().makeScale(a, b, d || 1).setPosition(u, y, out);
      add(kind, g, frame.clone().multiply(local), new T.Color(color));
    }
    part('shop-glass', 0x586f7c, 0, 0, 0.062, w - 0.015, h - 0.015);
    for (const side of [-1, 1]) {
      part('trim', 0x333735, side * (w / 2 - 0.009), 0, 0.038, 0.023, h, 0.081);
      part('flashing', 0x7a8084, 0, side * (h / 2 - 0.009), 0.034, w, 0.022, 0.081);
    }
    if (shelves[i]) {
      // Horizontal shelf edges and the two light strips in the Rivera survey.
      for (const v of [237, 355, 428, 501])
        part('shelf', 0x76766c, 0, (0.5 - v / 512) * h, 0.012, w - 0.06, 0.02, 0.028);
      for (const v of [60, 115])
        part('strip', 0xfdeecd, 0, (0.5 - v / 512) * h, 0.014, w * (v === 60 ? 0.95 : 0.62), 0.013, 0.018);
    } else if (display) {
      // Recessed dark aperture and a transom. Don't infer merchandise.
      part('trim', 0x303940, 0, h * 0.31, 0.061, w, 0.039, 0.044);
    }
  });
}

export function frontFinish(mat, kind) {
  if (kind === 'shop-glass') {
    mat.alpha = 0.37;
    mat.roughness = 0.095;
    mat.metallic = 0.51;
  } else if (kind === 'strip') {
    mat.emissiveColor.set(0.84, 0.72, 0.51);
  } else if (kind === 'display') {
    mat.roughness = 0.73;
    mat.metallic = 0;
    mat.albedoColor.set(0.81, 0.85, 0.82);
  } else if (kind === 'store') {
    mat.albedoColor.set(2.6, 2.7, 2.8);
    mat.metallic = 0.22;
  }
}

// Match the style-3 bands in facade.js at district scale. The projected
// frontage is a proxy, registered by elevation across adjacent LiDAR parts.
export function towerBands() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const c = canvas.getContext('2d');
  function rect(color, x, y, w, h) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  rect('#242b33', 0, 0, 512, 256);
  for (let i = 0; i < 4; i++) {
    const x = i * 128;
    rect(['#43535f', '#374b5a', '#39434b', '#58646d'][i], x + 2, 55, 124, 118);
    rect('#899ba0', x + 2, 173, 124, 78);
    rect('#c2cbcc', x + 2, 176, 124, 3);
    rect('#29313a', x + 2, 186, 124, 6);
    rect('#536164', x + 2, 234, 124, 17);
  }
  rect('#d1c8af', 0, 0, 18, 256);
  rect('#dfd5bf', 494, 0, 18, 256);
  rect('#f1e8cc', 0, 0, 512, 41);
  rect('#837e71', 0, 41, 512, 6);
  const shade = c.createLinearGradient(0, 47, 0, 166);
  shade.addColorStop(0, '#141820dc');
  shade.addColorStop(1, '#161f2300');
  rect(shade, 0, 47, 512, 119);
  return canvas;
}
