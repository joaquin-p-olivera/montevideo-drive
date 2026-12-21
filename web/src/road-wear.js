import * as THREE from 'three';
import { allowsTravel, streetRules } from './street-rules.js';

// A static, single channel mask of likely polished strips. Follow the
// traffic offsets, not the world-space texture projection. Max blending
// avoids black knots where several short centreline segments meet.
export function roadWear([w, h], network) {
  const scale = Math.min(3, 3072 / Math.max(w, h));
  const nx = Math.ceil(w * scale),
    ny = Math.ceil(h * scale);
  const data = new Uint8Array(nx * ny);
  for (const road of network) {
    const { pts, lane, median, width } = road;
    if (!Number.isFinite(lane) || !width) continue;
    const rules = streetRules(road);
    for (let i = 1; i < pts.length; i++) {
      const [x, y] = pts[i - 1],
        [ex, ey] = pts[i];
      const length = Math.hypot(ex - x, ey - y);
      if (length < 0.05) continue;
      const dx = (ex - x) / length,
        dy = (ey - y) / length;
      for (const sign of [-1, 1]) {
        if (!(allowsTravel(rules, sign > 0) ?? (sign > 0 || road.two_way || median > 0.5))) continue;
        for (const tire of [-0.78, 0.78]) {
          const lateral = sign * lane + tire;
          const ax = x + dy * lateral,
            ay = y - dx * lateral;
          const samples = Math.ceil(length * scale * 2);
          for (let k = 0; k <= samples; k++) {
            const u = ((ax + (k * (ex - x)) / samples) / w + 0.5) * nx - 0.5;
            const v = ((ay + (k * (ey - y)) / samples) / h + 0.5) * ny - 0.5;
            for (let a = Math.max(0, Math.ceil(u - 2)); a <= Math.min(nx - 1, u + 2); a++)
              for (let b = Math.max(0, Math.ceil(v - 2)); b <= Math.min(ny - 1, v + 2); b++) {
                const d = (((a - u) * w) / nx) ** 2 + (((b - v) * h) / ny) ** 2;
                if (d < 0.36) data[b * nx + a] = Math.max(data[b * nx + a], 255 * (1 - d / 0.36) ** 2);
              }
          }
        }
      }
    }
  }
  const mask = new THREE.DataTexture(data, nx, ny, THREE.RedFormat);
  mask.magFilter = THREE.LinearFilter;
  mask.minFilter = THREE.LinearMipmapLinearFilter;
  mask.generateMipmaps = true;
  mask.needsUpdate = true;
  return mask;
}
