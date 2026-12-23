import { smoothstep } from './light-profile.mjs';
import { paint } from './linear-color.mjs';

// Project only the illuminated openings already used to build shopGlass.
// Coordinates here are model-space X/Z. The lamp raster starts at the north edge.
// BA encode warm and cool irradiance separately. RG belong to the street lamps.
export function shopSpill(data, nx, ny, w, h, openings) {
  const sx = nx / w,
    sy = ny / h;
  for (const { width, height, position, angle, tint, display } of openings) {
    const [x, , z] = position;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const color = paint(tint ?? 0xffffff);
    const cool = smoothstep(color.b / Math.max(0.01, color.r), 0.29, 1.04);
    const power = Math.min(1, height / 2.4) * Math.min(1, width / 1.8) * (display ? 1 : 0.79);
    const reach = 5.6,
      bound = reach + width * 0.5;
    const left = Math.max(0, Math.floor((x - bound + w / 2) * sx));
    const right = Math.min(nx - 1, Math.floor((x + bound + w / 2) * sx));
    const top = Math.max(0, Math.floor((z - bound + h / 2) * sy));
    const bottom = Math.min(ny - 1, Math.floor((z + bound + h / 2) * sy));
    for (let j = top; j <= bottom; j++)
      for (let i = left; i <= right; i++) {
        const dx = (i + 0.5) / sx - w / 2 - x,
          dz = (j + 0.5) / sy - h / 2 - z;
        const forward = dx * s + dz * c;
        if (forward <= 0 || forward >= reach) continue;
        const side = Math.max(0, Math.abs(dx * c - dz * s) - width * 0.5);
        const d2 = forward * forward + side * side;
        if (d2 >= reach * reach) continue;
        // Finite aperture. The far edge wraps softly around each jamb,
        // with a narrow falloff along the plane of the storefront.
        const lateral = 1 - smoothstep(side, 0, 0.48 + forward * 0.95);
        const edge = smoothstep(forward, 0, 0.44);
        // Larger windows reach farther across the footway. Retain the
        // footprint cutoff and keep the spill behind each wall at zero.
        const spread = 0.14 - 0.064 * smoothstep(width * height, 1.8, 7);
        const energy = (power * edge * lateral * (1 - d2 / (reach * reach)) ** 2) / (1 + spread * d2);
        const p = (j * nx + i) * 4;
        const value = Math.min(1, energy) * 255;
        // Adjacent windows can overlap at a corner. Cap the combined energy.
        const warm = data[p + 2] + value * (1 - cool),
          white = data[p + 3] + value * cool;
        const k = 255 / Math.max(255, warm + white);
        data[p + 2] = Math.round(k * warm);
        data[p + 3] = Math.round(k * white);
      }
  }
}
