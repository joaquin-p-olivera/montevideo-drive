import * as Geo from './geometry/index.js';
// Street-lamp light for night scenes, baked into one top-down light map.
//
// The red channel holds how much lamp light reaches each point of the map (soft pools under every
// lamp head, added up). The green channel holds the ground height there, so a fragment knows how
// far above the street it is: walls get light on their lower floors only, roofs and treetops none.
// Every standard material in the scene samples the map once and adds the light to its emissive
// term, modulated by its own albedo, so asphalt, tiles, walls and cars are all lit consistently.
import { shopSpill } from './shop-spill.js';

const SIZE = 2048;
import { DIRECT, REACH, lampProfile, lampLevel } from './light-profile.mjs';
export { lampProfile, lampLevel };
const LAMP_COLOR = new Geo.Pigment(1.0, 0.86, 0.68); // warm-white LED (IM has replaced sodium lamps)

export const lampUniforms = {
  uLampMap: { value: null },
  uLampArea: { value: new Geo.Tuple() }, // x0, y0, width, height in local metres
  uLampHeight: { value: new Geo.UV() }, // min, range of the encoded ground height
  uLampColor: { value: LAMP_COLOR.clone().multiplyScalar(2.2) },
  uLampNight: { value: 0 },
};

export function buildLampMap(heads, ground, openings = []) {
  const w = ground.w,
    h = ground.h;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.globalCompositeOperation = 'lighter';
  const sx = SIZE / w,
    sy = SIZE / h;
  // Pool profile: illuminance under a lamp 8.5 m up falls roughly like cos^3 of the incidence angle.
  const distances = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1].map((f) => f * DIRECT);
  const stops = distances.concat([21, 25, 29, 33, 36, REACH]).map((d) => {
    const [red, green] = lampProfile(d);
    return [d / REACH, `rgb(${red},${green},0)`];
  });
  for (const [x, y] of heads) {
    const px = (x + w / 2) * sx,
      py = (h / 2 - y) * sy;
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(1, sy / sx);
    const r = REACH * sx;
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    for (const [f, c] of stops) g.addColorStop(f, c);
    ctx.fillStyle = g;
    ctx.fillRect(-r, -r, 2 * r, 2 * r);
    ctx.restore();
  }
  // Ground height in the green channel (bilinear from the 2 m DTM).
  const img = ctx.getImageData(0, 0, SIZE, SIZE);
  let lo = Infinity,
    hi = -Infinity;
  for (const v of ground.height) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const range = Math.max(1, hi - lo);
  for (let j = 0; j < SIZE; j++) {
    const y = h / 2 - (j + 0.5) / sy;
    for (let i = 0; i < SIZE; i++) {
      const x = (i + 0.5) / sx - w / 2;
      const k = (j * SIZE + i) * 4;
      img.data[k] = lampLevel(img.data[k], img.data[k + 1]);
      img.data[k + 3] = 0;
      img.data[k + 1] = Math.round((255 * (ground.heightAt(x, y) - lo)) / range);
    }
  }
  // Use raw channels so changing alpha cannot premultiply the lamp and
  // height data. The north-first raster is sampled directly, without flipY.
  const data = new Uint8Array(img.data.buffer);
  shopSpill(data, SIZE, SIZE, w, h, openings);
  const tex = new Geo.Raster(data, SIZE, SIZE);
  tex.needsUpdate = true;
  tex.colorSpace = Geo.linearSpace;
  tex.generateMipmaps = false;
  tex.minFilter = tex.magFilter = Geo.smooth;
  lampUniforms.uLampMap.value = tex;
  lampUniforms.uLampArea.value.set(-w / 2, -h / 2, w, h);
  lampUniforms.uLampHeight.value.set(lo, range);
  return tex;
}
