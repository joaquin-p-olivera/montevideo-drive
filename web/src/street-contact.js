import { drivewayWear } from './driveway-wear.js';
import * as THREE from 'three';

// One top-down channel, in local east/north coordinates. Compose with max
// so shared triangle edges cannot make darker seams. No per-frame update.
export function streetContact(city, props, roadAt) {
  const [w, h] = city.size;
  const scale = Math.min(4, 4096 / Math.max(w, h));
  const nx = Math.ceil(w * scale),
    ny = Math.ceil(h * scale);
  const field = new Uint8Array(nx * ny);
  const { stamp, segment } = brush(field, nx, ny, w, h);
  const { curb_pos: c, wall_pos: p, wall_bld: ids } = city.arrays;
  // Each quad starts at the two lower corners. Use that edge even
  // when the elevation change along the street exceeds the curb height.
  for (let i = 0; i < c.length; i += 12) {
    // A soft skirt and the narrower occlusion at the 15 cm step share
    // one channel. Keep the core wider than one texel even at a diagonal.
    segment(c[i], c[i + 1], c[i + 3], c[i + 4], 0.85, 77);
    segment(c[i], c[i + 1], c[i + 3], c[i + 4], 0.43, 164);
  }
  // Only ground-level edges. A setback roof or overhang must not leave
  // a second dark outline across the pavement below it.
  for (let i = 0; i < ids.length; i += 3) {
    const base = city.buildings[ids[i]][0];
    for (let j = 0; j < 3; j++) {
      const a = (i + j) * 3,
        b = (i + ((j + 1) % 3)) * 3;
      if (p[a + 2] <= base + 0.25 && p[b + 2] <= base + 0.25)
        segment(p[a], p[a + 1], p[b], p[b + 1], 1.1, 175);
    }
  }
  for (const [x, y, , angle] of props.containers) {
    const dx = 0.55 * Math.cos(angle),
      dy = 0.55 * Math.sin(angle);
    segment(x - dx, y - dy, x + dx, y + dy, 1.12, 222);
  }
  for (const { x, y, heading } of props.furniture.benches) {
    const dx = -0.72 * Math.sin(heading),
      dy = 0.72 * Math.cos(heading);
    segment(x - dx, y - dy, x + dx, y + dy, 0.68, 160);
  }
  for (const { x, y } of props.furniture.bins) stamp(x, y, 0.65, 210);
  for (const [x, y] of props.lamps) stamp(x, y, 0.48, 160);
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

function brush(field, nx, ny, w, h) {
  const scale = Math.min(nx / w, ny / h);
  function stamp(x, y, radius, strength) {
    const u = (x / w + 0.5) * nx - 0.5,
      v = (y / h + 0.5) * ny - 0.5,
      r = radius * scale;
    const maxX = Math.min(nx - 1, Math.floor(u + r)),
      maxY = Math.min(ny - 1, Math.floor(v + r));
    for (let j = Math.max(0, Math.ceil(v - r)); j <= maxY; j++) {
      for (let i = Math.max(0, Math.ceil(u - r)); i <= maxX; i++) {
        const d = 1 - ((i - u) ** 2 + (j - v) ** 2) / (r * r);
        if (d > 0) field[j * nx + i] = Math.max(field[j * nx + i], strength * d * d);
      }
    }
  }
  function segment(x, y, ex, ey, radius, strength) {
    const n = Math.max(1, Math.ceil(Math.hypot(ex - x, ey - y) * scale));
    for (let i = 0; i <= n; i++) stamp(x + ((ex - x) * i) / n, y + ((ey - y) * i) / n, radius, strength);
  }
  return { stamp, segment };
}

// Complete the static contact map after pruning and survey corrections,
// before the first upload and before culling starts to reorder instances.
function rootStamp(texture, x, y, r, w, h) {
  const { width, height, data } = texture.image;
  const u = ((x + w / 2) * width) / w,
    v = ((y + h / 2) * height) / h;
  for (let j = Math.max(0, Math.floor(v) - 1); j <= Math.min(height - 1, Math.floor(v) + 1); j++) {
    for (let i = Math.max(0, Math.floor(u) - 1); i <= Math.min(width - 1, Math.floor(u) + 1); i++) {
      const k = 4 * (j * width + i);
      const dx = Math.round((u - i - 0.5) * 80),
        dy = Math.round((v - j - 0.5) * 80);
      if (data[k + 3] && (data[k] - 128) ** 2 + (data[k + 1] - 128) ** 2 <= dx * dx + dy * dy) continue;
      data[k] = dx + 128;
      data[k + 1] = dy + 128;
      data[k + 2] = Math.round(255 * Math.min(0.76, r + 0.28));
      data[k + 3] = 255;
    }
  }
}

export function groundContacts(texture, ground, meshes, stops = []) {
  const { data, width, height } = texture.image;
  const { stamp, segment } = brush(data, width, height, ground.w, ground.h);
  for (const mesh of meshes) {
    if (!mesh.isInstancedMesh || mesh.userData.instanceLOD?.near === false) continue;
    const trunks = mesh.name === 'tree-trunks',
      palms = mesh.name === 'palm-trunks';
    const column = mesh.name === 'Farmashop columns',
      post = mesh.name === 'signal-poles';
    const wall = !!mesh.geometry.attributes.finishData;
    if (!(trunks || palms || column || post || wall)) continue;
    const e = mesh.instanceMatrix.array;
    for (let i = 0; i < mesh.count * 16; i += 16) {
      const x = e[i + 12],
        y = -e[i + 14];
      if (trunks || palms) {
        const r = palms ? mesh.userData.rootRadius : 0.105 * Math.hypot(e[i], e[i + 2]);
        rootStamp(texture.userData.roots, x, y, r, ground.w, ground.h);
        stamp(x, y, r * 2 + 1.18, 85);
        stamp(x, y, r * 1.8 + 0.46, 239);
      } else if (column || post) {
        stamp(x, y, column ? 1.08 : 0.58, 213);
      } else {
        // Only solid, upright bays touching grade. Exclude balconies, sills,
        // signs and tilted lintels even where a building sits on a slope.
        if (e[i + 5] < 0.45 || Math.abs(e[i + 1]) > 0.01) continue;
        const bottom = e[i + 13] - 0.5 * e[i + 5];
        const z = ground.heightAt(x, y);
        if (bottom > z + 0.18 || bottom + e[i + 5] < z) continue;
        const dx = e[i] * 0.5,
          dy = -e[i + 2] * 0.5;
        const halfDepth = 0.5 * Math.hypot(e[i + 8], e[i + 10]);
        if (halfDepth > 1) continue;
        segment(x - dx, y - dy, x + dx, y + dy, 0.74 + halfDepth, 189);
      }
    }
  }
  for (const [x, y, , heading, kind = 2] of stops) {
    const c = Math.cos(heading),
      s = Math.sin(heading);
    // Match the local +X and +Z axes of the rotated shelter.
    const foot = (u, v) => stamp(x + u * c + v * s, y + u * s - v * c, 0.47, 175);
    if (!kind) {
      foot(0, 0);
      continue;
    }
    if (kind === 1) {
      for (const u of [-0.75, 0.75]) for (const v of [-1.6, 1.6]) foot(u, v);
      foot(1, 2.1);
    } else {
      for (const v of [-1.7, 1.7]) foot(-0.6, v);
      foot(1, -2.3);
    }
    segment(x - 0.32 * c - s, y - 0.32 * s + c, x - 0.32 * c + s, y - 0.32 * s - c, 1.18, 99);
  }
  texture.userData.roots.needsUpdate = true;
  texture.needsUpdate = true;
}
