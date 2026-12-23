import { Texture } from '@babylonjs/core';
import { pavementField, rainField } from './rain-field.js';

// The Babylon adapter projects streets in 3 m UVs and sidewalks in 1.85 m.
// Composite locally from the CC0 scans in public/textures/CREDITS.md. A
// twelve-metre macro tile keeps the scan density on Rivera (4096 px) while
// breaking up its repetition. No street photography is baked into this layer.
const sets = new WeakMap();
const fieldSize = 1024;
const scan = async (name) => {
  const image = new Image();
  image.src = './textures/' + name;
  await image.decode();
  return image;
};
function layer(size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  return canvas.getContext('2d');
}
function pixels(source, size, repeats = 1) {
  const ctx = layer(size);
  const span = size / repeats;
  for (let y = 0; y < repeats; y++)
    for (let x = 0; x < repeats; x++) ctx.drawImage(source, x * span, y * span, span, span);
  const data = ctx.getImageData(0, 0, size, size);
  ctx.canvas.width = 0;
  return data;
}
function upload(texture, ctx, scale, linear) {
  const map = texture(ctx.canvas);
  ctx.canvas.width = 0;
  map.gammaSpace = !linear;
  map.wrapU = map.wrapV = Texture.WRAP_ADDRESSMODE;
  map.uScale = map.vScale = scale;
  return map;
}
function packed(texture, data, linear = true) {
  const ctx = layer(fieldSize);
  ctx.putImageData(new ImageData(data, fieldSize, fieldSize), 0, 0);
  return upload(texture, ctx, 0.25, linear);
}

// Remove the strong fissure repeated every three metres in Asphalt 02.
// Offset to an intact strip in all three channels. The long cracks instead
// come from the same large field used to wear the road paint.
function repair(image) {
  const tile = layer(1024);
  const data = pixels(image, 1024),
    p = data.data;
  for (let x = 30; x < 220; x++) {
    const t = Math.min(1, Math.max(0, (94 - Math.abs(x - 125)) / 45));
    const mix = t * t * (3 - 2 * t);
    for (let y = 0; y < 1024; y++) {
      const i = (y * 1024 + x) * 4,
        j = (((y + 174) % 1024) * 1024 + x + 348) * 4;
      for (let c = 0; c < 3; c++) p[i + c] += (p[j + c] - p[i + c]) * mix;
    }
  }
  tile.putImageData(data, 0, 0);
  return tile.canvas;
}

async function macrotile(texture, image, pigment, size) {
  const ctx = layer(size);
  const span = size / 4;
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) ctx.drawImage(image, x * span, y * span, span, span);
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(pigment, 0, 0, size, size);
  // Release the large drawing surface rather than keep a 4K CPU canvas alive.
  const blob = await new Promise((resolve) => ctx.canvas.toBlob(resolve, 'image/jpeg', 0.94));
  ctx.canvas.width = 0;
  if (!blob) throw Error('Pavement atlas encoding failed');
  const url = URL.createObjectURL(blob);
  const tile = texture(url);
  tile.onLoadObservable.addOnce(() => URL.revokeObjectURL(url));
  tile.uScale = tile.vScale = 0.25;
  return tile;
}
async function roads(texture) {
  const [gravel, asphalt, relief, roughness, cracks] = await Promise.all(
    [
      'gravel_concrete_diff_1k.jpg',
      'asphalt_02_diff_1k.jpg',
      'asphalt_02_nor_1k.jpg',
      'asphalt_02_rough_1k.jpg',
      'fractures.png',
    ].map(scan)
  );
  const { wet, dry, pigment, paint } = pavementField(
    fieldSize,
    pixels(repair(roughness), fieldSize, 4).data,
    pixels(cracks, fieldSize).data
  );
  const wear = layer(fieldSize);
  wear.putImageData(new ImageData(pigment, fieldSize, fieldSize), 0, 0);
  const road_concrete = await macrotile(texture, gravel, wear.canvas, 4096);
  const road = await macrotile(texture, repair(asphalt), wear.canvas, 2048);
  wear.canvas.width = 0;
  const normal = upload(texture, repair(relief).getContext('2d'), 1, true);
  return {
    road_concrete,
    road,
    normal,
    mark: packed(texture, paint, false),
    dry: packed(texture, dry),
    wet: packed(texture, wet),
  };
}

// Three repeats of the original 1.85 m survey scale. Distinct tile tint,
// sediment and worn edges share the same texels in the colour and ORM maps.
export function ageSidewalk(p, orm, field, size) {
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const u = (x * 18) / size,
        v = (y * 18) / size;
      const edge = Math.min(Math.abs(u - Math.round(u)), Math.abs(v - Math.round(v)));
      const joint = Math.max(0, 1 - edge / 0.036);
      const rim = Math.max(0, 1 - edge / 0.175);
      const deposit = (field[i + 2] - 3) / 113;
      const tile = 0.98 + 0.046 * Math.sin(73 * Math.floor(u) + 17 * Math.floor(v));
      const chip = Math.max(0, (111 - p[i]) / 111);
      // Pit sediment follows chipped edges rather than a uniform wash.
      const sediment = (0.14 + 0.35 * deposit) * chip * rim;
      const dirt = 0.105 * rim + deposit * (0.19 + 0.24 * rim) + sediment;
      const value = (p[i] * 0.36 + p[i + 1] * 0.5 + p[i + 2] * 0.14) * tile * (1 - dirt) * (1 - 0.47 * joint);
      p[i] = value * (1.014 + 0.04 * deposit);
      p[i + 1] = value;
      p[i + 2] = value * (0.98 - 0.08 * deposit);
      orm[i] = Math.max(48, 250 - 84 * joint - 60 * chip - 31 * deposit - 46 * sediment);
      // Rough, chipped edges stay matte even in the wet preset.
      orm[i + 1] = Math.max(142, orm[i + 1] + 34 * joint + 26 * rim + 13 * chip - 44 * deposit);
      orm[i + 2] = 0;
      orm[i + 3] = 255;
    }
}

function sidewalk(texture, tiles, rough) {
  const size = 1024;
  const image = pixels(tiles, size, 3),
    orm = pixels(rough, size, 3);
  const mask = layer(256);
  mask.putImageData(new ImageData(rainField(256, 0.45), 256, 256), 0, 0);
  ageSidewalk(image.data, orm.data, pixels(mask.canvas, size).data, size);
  mask.canvas.width = 0;
  const color = layer(size),
    material = layer(size);
  color.putImageData(image, 0, 0);
  material.putImageData(orm, 0, 0);
  return { color: upload(texture, color, 1 / 3, false), orm: upload(texture, material, 1 / 3, true) };
}

export function dampPaving(materials, wet) {
  for (const kind of ['sidewalk', 'promenade', 'beach-path', 'curb']) {
    const mat = materials.get(kind);
    if (!mat) continue;
    const path = kind === 'beach-path';
    mat.albedoColor.set(...(wet ? [0.46, 0.57, 0.72] : [0.82, 0.89, 0.98]));
    mat.roughness = wet ? (path ? 0.56 : 0.73) : 0.94;
    mat.metallic = 0;
  }
}

// The same 1.20 m rose band cadence and 40 cm tile grid as the surveyed
// Rambla in world.js. Bake joints into mipmaps for oblique driving views.
export function weatherPaving(p, size, path, field) {
  // The concrete scan has no pre-existing grid. Its red channel averages
  // 148 in sRGB. Preserve pits and aggregate under both paving colours.
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const u = (x * 6) / size,
        v = (y * 6) / size;
      const grout = Math.min(Math.abs(u - Math.round(u)), Math.abs(v - Math.round(v)));
      const band = u % 3 < 0.51;
      const grain = Math.max(-0.36, Math.min(0.21, (p[i] - 148) / 144));
      // Reuse the periodic depression field as a dry sediment mask. Dirt
      // collects along joints, with a wider dusty margin in the low spots.
      const deposit = (field[i + 2] - 3) / 113;
      const joint = Math.max(0, 1 - grout / 0.03);
      const margin = Math.max(0, 1 - grout / 0.13);
      const tile = 0.945 + 0.048 * Math.sin(9 * Math.floor(u) + 31 * Math.floor(v));
      const dirt = deposit * (0.09 + 0.16 * margin) + 0.07 * margin;
      const tone = (tile + grain) * (1 - 0.42 * joint) * (1 - dirt);
      p[i] = tone * (path ? 72 : band ? 157 : 188);
      p[i + 1] = tone * (path ? 79 : band ? 110 : 178);
      p[i + 2] = tone * (path ? 91 : band ? 106 : 161);
    }
}

function coastalPaving(texture, source, path) {
  const size = 768,
    scan = pixels(source, size),
    color = layer(size);
  // Dirt varies over centimetres. Upsample just the mask so the aggregate
  // and the thin grout lines retain the full 320 texels per metre.
  const n = size / 4,
    mask = layer(n);
  mask.putImageData(new ImageData(rainField(n, 0.48), n, n), 0, 0);
  const field = pixels(mask.canvas, size);
  mask.canvas.width = 0;
  weatherPaving(scan.data, size, path, field.data);
  color.putImageData(scan, 0, 0);
  return upload(texture, color, 1, false);
}

export async function finishGround(mat, kind, texture) {
  if (kind === 'promenade' || kind === 'beach-path') {
    const source = await scan('gravel_concrete_diff_1k.jpg');
    mat.albedoTexture = coastalPaving(texture, source, kind === 'beach-path');
    mat.roughness = 0.84;
    return;
  }
  if (!['road', 'road_concrete', 'mark', 'sidewalk', 'curb'].includes(kind)) return;
  if (kind === 'curb') {
    mat.metallicTexture = texture('./textures/concrete_pavement_rough_1k.jpg');
    mat.metallicTexture.gammaSpace = false;
    mat.roughness = 0.87;
    mat.metallic = 0;
  } else if (kind === 'sidewalk') {
    const [tiles, rough] = await Promise.all(
      ['concrete_tiles_diff_1k.jpg', 'concrete_tiles_rough_1k.jpg'].map(scan)
    );
    const maps = sidewalk(texture, tiles, rough);
    mat.albedoTexture = maps.color;
    mat.metallicTexture = maps.orm;
    mat.useAmbientOcclusionFromMetallicTextureRed = true;
    mat.roughness = 0.82;
  } else {
    if (!sets.has(texture)) sets.set(texture, roads(texture));
    const maps = await sets.get(texture);
    mat.albedoTexture = maps[kind];
    if (kind === 'mark') {
      mat.roughness = 0.44;
      return;
    }
    mat.metadata = { ...mat.metadata, pavement: maps };
    mat.bumpTexture = maps.normal;
    mat.useAmbientOcclusionFromMetallicTextureRed = true;
  }
  mat.useRoughnessFromMetallicTextureAlpha = false;
  mat.useRoughnessFromMetallicTextureGreen = true;
  mat.useMetallnessFromMetallicTextureBlue = true;
}
