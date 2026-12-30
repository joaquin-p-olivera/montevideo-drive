import * as Geo from './geometry/index.js';

// Share the facade samplers with the main city. Colour and data maps must
// never share a colour space, even if they reference the same source image.
const tiles = new Map();
export function loadTiled(name, srgb = true) {
  const key = name + ':' + srgb;
  if (!tiles.has(key)) {
    const t = new Geo.ImageSource().load(`./textures/${name}_1k.jpg`, undefined, undefined, () =>
      console.warn('[world] texture missing', name)
    );
    t.wrapS = t.wrapT = Geo.repeat;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = Geo.srgb;
    tiles.set(key, t);
  }
  return tiles.get(key);
}

export const glass = 0x364551;
export const railingGlass = 0xb9c3cf;
export const GRILLE = Symbol('vertical grille'),
  RAIL = Symbol('horizontal rail');
export const PLASTER = 1,
  BRICK = 2,
  TIMBER = 3,
  METAL = 4,
  STONE = 5,
  SHUTTER = 6,
  SLIP_TILE = 7,
  CORRUGATED = 8;

// Keep a single draw for all opaque details. Surface data per instance is
// (finish, horizontal origin in metres, bottom height above local datum).
export function exteriorMaterial() {
  const mat = new Geo.Finish({
    map: loadTiled('clay_plaster_diff'),
    normalMap: loadTiled('clay_plaster_nor', false),
    roughness: 0.88,
  });

  return mat;
}
