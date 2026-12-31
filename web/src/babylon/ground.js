import { walkSource, walkSites } from '../rivera-lab/walk-kit.js';
import { DryGround } from '../rivera-lab/dry-ground.js';
import { filmTexture } from './film.js';
import { Texture } from '@babylonjs/core';
import { pavementField, rainField } from './rain-field.js';

// The Babylon adapter projects streets in 3 m UVs and sidewalks in 1.85 m.
// Composite locally from the CC0 scans in public/textures/CREDITS.md. The
// repeating scans keep their native resolution. The non-repeating wear
// within each twelve-metre patch lives in the fourth ORM channel. No street photography is baked into this layer.
const sets = new WeakMap();
const fieldSize = 1024;
function photo(name) {
  const image = new Image();
  image.src = './textures/' + name;
  return image;
}
async function scan(name) {
  const image = photo(name);
  await image.decode();
  return image;
}

const asphaltScans = [
  'asphalt_02_diff_1k.jpg',
  'asphalt_02_nor_1k.jpg',
  'asphalt_02_rough_1k.jpg',
  'fractures.png',
];
const sidewalkScans = ['concrete_tiles_diff_1k.jpg', 'concrete_tiles_rough_1k.jpg'];
const coastalScan = 'gravel_concrete_diff_1k.jpg';

// Normal Play uses the district scans. Let the browser transfer the exact
// files present in this view during actor assembly. Decode only on demand,
// sharing the gravel scan between both paths without retaining a global cache.
export function playScans(groups, create = photo, block = false, high = false, peak = false) {
  const kinds = new Set(groups.map((g) => g.kind));
  const images = new Map();
  function queue(name) {
    if (!images.has(name)) images.set(name, create(name));
  }
  if (kinds.has('promenade') || kinds.has('beach-path')) queue(coastalScan);
  if (kinds.has('road') || kinds.has('mark') || kinds.has('road_concrete'))
    asphaltScans.forEach((name) => queue(surfaceScan(name, high, peak)));
  if (kinds.has('sidewalk')) {
    if (!block || !walkSource()) sidewalkScans.forEach(queue);
    if (block) queue(surfaceScan('concrete_pavement_diff_1k.jpg', high, peak));
  }
  return async (name) => {
    const image = images.get(name);
    if (!image) return scan(name);
    await image.decode();
    return image;
  };
}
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
  // Raw bytes preserve RGB even where the wear channel is close to zero.
  const map = texture({
    data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    width: fieldSize,
    height: fieldSize,
  });
  map.gammaSpace = !linear;
  map.uScale = map.vScale = 0.25;
  return map;
}

// Remove the strong fissure repeated every three metres in Asphalt 02.
// Offset to an intact strip in all three channels. The long cracks instead
// come from the same large field used to wear the road paint.
function repair(image) {
  const size = image.naturalWidth;
  const scale = size / 1024;
  const tile = layer(size);
  const data = pixels(image, size),
    p = data.data;
  for (let x = 30 * scale; x < 220 * scale; x++) {
    const t = Math.min(1, Math.max(0, (94 - Math.abs(x / scale - 125)) / 45));
    const mix = t * t * (3 - 2 * t);
    for (let y = 0; y < size; y++) {
      const i = (y * size + x) * 4,
        j = (((y + 174 * scale) % size) * size + x + 348 * scale) * 4;
      for (let c = 0; c < 3; c++) p[i + c] += (p[j + c] - p[i + c]) * mix;
    }
  }
  tile.putImageData(data, 0, 0);
  return tile.canvas;
}

// Combine the repaired base with a finer copy. Match
// aggregate highlights to the normal field and keep fitted UVs unchanged.
export function aggregate(base, fine, linear) {
  for (let i = 0; i < base.length; i += 4) {
    if (linear) {
      const x = (base[i] - 128 + 0.44 * (fine[i] - 128)) / 127;
      const y = (base[i + 1] - 128 + 0.44 * (fine[i + 1] - 128)) / 127;
      const z = Math.max(0.1, (base[i + 2] - 128) / 127);
      const scale = 127 / Math.hypot(x, y, z);
      base[i] = 128 + x * scale;
      base[i + 1] = 128 + y * scale;
      base[i + 2] = 128 + z * scale;
    } else {
      const detail = (fine[i + 1] - fine[(i + 9) % fine.length]) * 0.31;
      for (let c = 0; c < 3; c++) base[i + c] += detail;
    }
  }
}

function roadScan(texture, image, linear, district) {
  const scan = repair(image);
  // Keep native 4K samples. A second copy would double the working set
  // and reduce the scan to the district compositor's 2048 px canvas.
  if (!district || scan.width === 4096) return upload(texture, scan.getContext('2d'), 1, linear);
  const ctx = layer(2048);
  const base = pixels(scan, 2048);
  const fine = pixels(scan, 2048, 2);
  aggregate(base.data, fine.data, linear);
  ctx.putImageData(base, 0, 0);
  return upload(texture, ctx, 1, linear);
}

export function surfaceScan(name, high, peak) {
  if (high && peak) {
    if (name === 'asphalt_02_diff_1k.jpg') return 'peak/asphalt_02_diff_4k.jpg';
    if (name === 'asphalt_02_nor_1k.jpg') return 'peak/asphalt_02_nor_gl_4k.jpg';
  }
  return high ? filmTexture('./textures/' + name).slice('./textures/'.length) : name;
}

async function roads(texture, district, high, pooled, peak, read) {
  const [asphalt, relief, roughness, cracks] = await Promise.all(
    asphaltScans.map((name) => read(surfaceScan(name, high, peak)))
  );
  const { wet, dry, paint } = pavementField(
    fieldSize,
    pixels(repair(roughness), fieldSize, 4).data,
    pixels(cracks, fieldSize).data,
    pooled
  );
  const road_concrete = texture('./textures/gravel_concrete_diff_1k.jpg');
  const road = roadScan(texture, asphalt, false, district);
  const normal = roadScan(texture, relief, true, district);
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
      const tile = 0.97 + 0.078 * Math.sin(73 * Math.floor(u) + 17 * Math.floor(v));
      const chip = Math.max(0, (111 - p[i]) / 111);
      // Pit sediment follows chipped edges rather than a uniform wash.
      const sediment = (0.14 + 0.35 * deposit) * chip * rim;
      const dirt = 0.125 * rim + deposit * (0.24 + 0.29 * rim) + sediment;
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

// Rebuild the full repeating field from the kit's four healthy faces.
// Sample past atlas gutters, then weather the continuous 18 x 18 grid once.
function fieldPixels(atlas, size) {
  const ctx = layer(size);
  ctx.imageSmoothingQuality = 'high';
  const edge = (i) => Math.round((i * size) / 18);
  for (let y = 0; y < 18; y++)
    for (let x = 0; x < 18; x++) {
      const key = (x * 13 + y * 17 + x * y * 7 + (x ^ (y * 3)) * 5 + (x >> 1) + (y >> 2)) % 4;
      ctx.drawImage(
        atlas,
        key * 256 + 7,
        7,
        242,
        242,
        edge(x),
        edge(y),
        edge(x + 1) - edge(x),
        edge(y + 1) - edge(y)
      );
    }
  const image = ctx.getImageData(0, 0, size, size);
  ctx.canvas.width = 0;
  return image;
}
function sidewalk(texture, tiles, rough, stone, district, atlas) {
  const size = district ? 2048 : 1024;
  const image = atlas ? fieldPixels(atlas, size) : pixels(tiles, size, 3),
    orm = atlas ? new ImageData(size, size) : pixels(rough, size, 3);
  if (atlas)
    for (let i = 0; i < image.data.length; i += 4)
      orm.data[i + 1] = Math.min(226, 190 + (160 - image.data[i + 1]) * 0.48);
  const mask = layer(256);
  mask.putImageData(new ImageData(rainField(256, 0.45), 256, 256), 0, 0);
  ageSidewalk(image.data, orm.data, pixels(mask.canvas, size).data, size);
  if (stone) {
    // Light aggregate remains visible through the worn cement. Avoid
    // black joints turning the shaded pavement into a grid at distance.
    const grain = pixels(stone, size, 2).data;
    for (let i = 0; i < image.data.length; i += 4) {
      const grey = atlas
        ? 0.58 * image.data[i + 1] + 0.31 * grain[i]
        : 0.57 * image.data[i + 1] + 0.42 * grain[i];
      image.data[i] = grey * 1.043;
      image.data[i + 1] = grey * 1.012;
      image.data[i + 2] = grey * 0.948;
      orm.data[i] = 0.63 * orm.data[i] + 84;
    }
  }
  mask.canvas.width = 0;
  const color = layer(size),
    material = layer(size);
  color.putImageData(image, 0, 0);
  material.putImageData(orm, 0, 0);
  return { color: upload(texture, color, 1 / 3, false), orm: upload(texture, material, 1 / 3, true) };
}

export function dampPaving(materials, wet, play = false) {
  const mix = (dry, damp) => (1 - wet) * dry + wet * damp;
  for (const kind of ['road', 'road_concrete', 'mark', 'sidewalk', 'curb']) {
    const finish = materials.get(kind)?.pluginManager?.getPlugin('Dry ground');
    if (finish) finish.dry = 1 - wet;
  }
  for (const kind of ['sidewalk', 'promenade', 'beach-path', 'curb']) {
    const mat = materials.get(kind);
    if (!mat) continue;
    const path = kind === 'beach-path';
    mat.albedoColor.set(mix(0.82, 0.46), mix(0.89, 0.57), mix(0.98, 0.72));
    // The sidewalk uses the existing tile roughness map. Broaden the sky
    // reflection across worn faces while keeping grout and kerbs matte.
    const tile = play && kind === 'sidewalk';
    mat.roughness = mix(0.94, tile ? 0.645 : path ? 0.56 : 0.73);
    if (tile) mat.environmentIntensity = mix(1, 1.06);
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

export async function finishGround(
  mat,
  kind,
  texture,
  block = false,
  district = false,
  high = false,
  pooled = false,
  peak = false,
  read = scan
) {
  if (kind === 'promenade' || kind === 'beach-path') {
    const source = await read(coastalScan);
    mat.albedoTexture = coastalPaving(texture, source, kind === 'beach-path');
    mat.roughness = 0.84;
    return;
  }
  if (!['road', 'road_concrete', 'mark', 'sidewalk', 'curb'].includes(kind)) return;
  const atlas = kind === 'sidewalk' && block && district && walkSource();
  if (block && district) {
    const finish = new DryGround(mat);
    if (atlas) {
      const mask = layer(512);
      mask.canvas.height = 256;
      mask.drawImage(atlas, 0, 256, 512, 256, 0, 0, 512, 256);
      finish.damage = upload(texture, mask, 1, true);
      finish.sites = walkSites;
    }
  }
  if (kind === 'curb') {
    mat.metallicTexture = texture('./textures/concrete_pavement_rough_1k.jpg');
    mat.metallicTexture.gammaSpace = false;
    mat.roughness = 0.87;
    mat.metallic = 0;
  } else if (kind === 'sidewalk') {
    const [tiles, rough] = atlas ? [] : await Promise.all(sidewalkScans.map(read));
    const maps = sidewalk(
      texture,
      tiles,
      rough,
      block && (await read(surfaceScan('concrete_pavement_diff_1k.jpg', high, peak))),
      district,
      atlas
    );
    mat.albedoTexture = maps.color;
    mat.metallicTexture = maps.orm;
    mat.useAmbientOcclusionFromMetallicTextureRed = true;
    mat.roughness = 0.82;
  } else {
    if (!sets.has(texture)) sets.set(texture, roads(texture, district, high, pooled, peak, read));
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

// Reuse the registered brick and plaster scans, including the matching
// normal UVs. Modulate the diffuse texture with vertical mineral runoff
// and concrete pores once at load time, with no extra sampler per pixel.
export function mineralWash(pixels, grit, size) {
  const mean = new Float32Array(size);
  let sum = 0;
  for (let i = 0; i < size * size; i++) {
    const v = grit[4 * i + 1];
    sum += v;
    mean[i % size] += v / size;
  }
  sum /= size * size;
  for (let x = 0; x < size; x++) {
    const streak = Math.min(0.16, Math.max(0, (sum - mean[x]) / 85));
    for (let y = 0; y < size; y++) {
      const j = 4 * (x + size * y);
      const porous = (grit[j + 1] - sum) / 340;
      const runoff = streak * (0.55 + 0.45 * Math.cos((2 * Math.PI * y) / size));
      const tint = 0.967 + Math.min(0.13, Math.max(-0.2, porous)) - runoff;
      for (let c = 0; c < 3; c++) pixels[j + c] *= tint - c * 0.065 * runoff;
    }
  }
}

export async function masonry(texture, source, district = false) {
  const size = district ? 2048 : 1024;
  const [finish, pores] = await Promise.all([
    scan(source.replace(/^\.\/textures\//, '')),
    scan('gravel_concrete_diff_1k.jpg'),
  ]);
  const color = pixels(finish, size);
  mineralWash(color.data, pixels(pores, size, 2).data, size);
  const ctx = layer(size);
  ctx.putImageData(color, 0, 0);
  return upload(texture, ctx, 1, false);
}
